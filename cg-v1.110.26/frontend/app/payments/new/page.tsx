'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, DollarSign, AlertCircle, Shield, Lock, Zap, Stethoscope, GraduationCap, Volleyball, Baby } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { casesAPI, clearfundAPI, familyFilesAPI, Case, FamilyFile, ObligationCategory, CreateObligationRequest, CategorySplitsResponse } from '@/lib/api';
import { Button, buttonVariants } from '@/components/ui/button';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { trackExpenseSubmitted } from '@/lib/analytics';

const categories: { value: ObligationCategory; label: string; description: string }[] = [
  { value: 'medical', label: 'Medical', description: 'Doctor visits, medications, therapy' },
  { value: 'education', label: 'Education', description: 'Tuition, supplies, tutoring' },
  { value: 'sports', label: 'Sports', description: 'Equipment, fees, uniforms' },
  { value: 'extracurricular', label: 'Extracurricular', description: 'Music lessons, clubs, activities' },
  { value: 'device', label: 'Device', description: 'Phone, tablet, computer' },
  { value: 'camp', label: 'Camp', description: 'Summer camp, day camp' },
  { value: 'clothing', label: 'Clothing', description: 'School clothes, seasonal items' },
  { value: 'transportation', label: 'Transportation', description: 'Travel costs, gas reimbursement' },
  { value: 'childcare', label: 'Childcare', description: 'Daycare, babysitting' },
  { value: 'child_support', label: 'Child support', description: 'Regular support payments' },
  { value: 'other', label: 'Other', description: 'Other child-related expenses' },
];

// Quick-create templates for common expense types
interface QuickTemplate {
  label: string;
  icon: React.ElementType;
  category: ObligationCategory;
  titlePrefix: string;
  receiptRequired: boolean;
  verificationRequired: boolean;
  description: string;
}

const QUICK_TEMPLATES: QuickTemplate[] = [
  {
    label: 'Doctor visit',
    icon: Stethoscope,
    category: 'medical',
    titlePrefix: 'Doctor visit — ',
    receiptRequired: true,
    verificationRequired: true,
    description: 'Medical appointment copay or bill',
  },
  {
    label: 'School supplies',
    icon: GraduationCap,
    category: 'education',
    titlePrefix: 'School supplies — ',
    receiptRequired: true,
    verificationRequired: true,
    description: 'Books, materials, or tuition',
  },
  {
    label: 'Sports and activities',
    icon: Volleyball,
    category: 'sports',
    titlePrefix: 'Sports — ',
    receiptRequired: true,
    verificationRequired: true,
    description: 'Equipment, fees, or uniforms',
  },
  {
    label: 'Childcare',
    icon: Baby,
    category: 'childcare',
    titlePrefix: 'Childcare — ',
    receiptRequired: false,
    verificationRequired: true,
    description: 'Daycare, babysitting, or after-school',
  },
];

// Combined type for Cases and Family Files
interface CaseOrFamilyFile {
  id: string;
  name: string;
  type: 'case' | 'family_file';
  status: string;
  /** Parent A (petitioner) for family files, so the split can say "You" and "The other parent". */
  parentAId?: string;
}

const inputClass =
  'w-full min-h-11 px-4 py-3 border border-border rounded-xl bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]/20 focus:border-[var(--portal-primary)] transition-colors';
const labelClass = 'block text-sm font-bold text-foreground mb-2';

async function fetchCasesAndFamilyFiles(): Promise<CaseOrFamilyFile[]> {
  // Load both Cases and Family Files in parallel
  const [casesData, familyFilesResponse] = await Promise.all([
    casesAPI.list().catch(() => [] as Case[]),
    familyFilesAPI.list().catch(() => ({ items: [] as FamilyFile[], total: 0 })),
  ]);

  const caseItems: CaseOrFamilyFile[] = casesData
    .filter(c => c.status === 'active')
    .map(c => ({ id: c.id, name: c.case_name, type: 'case' as const, status: c.status }));

  const familyFileItems: CaseOrFamilyFile[] = familyFilesResponse.items
    .filter(ff => ff.status === 'active')
    .map(ff => ({ id: ff.id, name: ff.title, type: 'family_file' as const, status: ff.status, parentAId: ff.parent_a_id }));

  return [...caseItems, ...familyFileItems];
}

function NewExpenseContent() {
  const router = useRouter();
  const { user } = useAuth();
  const [items, setItems] = useState<CaseOrFamilyFile[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ObligationCategory>('medical');
  const [totalAmount, setTotalAmount] = useState('');
  const [petitionerPercentage, setPetitionerPercentage] = useState(50);
  const [dueDate, setDueDate] = useState('');
  const [verificationRequired, setVerificationRequired] = useState(true);
  const [receiptRequired, setReceiptRequired] = useState(false);
  const [notes, setNotes] = useState('');

  // Category splits from agreement, keyed by the family file they were loaded for
  const [loadedSplits, setLoadedSplits] = useState<{ id: string; splits: CategorySplitsResponse } | null>(null);
  const [splitFromAgreementFlag, setSplitFromAgreement] = useState(false);
  const categorySplits = loadedSplits && loadedSplits.id === selectedCaseId ? loadedSplits.splits : null;
  const splitFromAgreement = splitFromAgreementFlag && categorySplits !== null;

  // Attestation
  const [includeAttestation, setIncludeAttestation] = useState(false);
  const [attestationText, setAttestationText] = useState('');

  useEffect(() => {
    let alive = true;
    fetchCasesAndFamilyFiles()
      .then((allItems) => {
        if (!alive) return;
        setItems(allItems);
        // Auto-select first item if available
        if (allItems.length > 0) setSelectedCaseId(allItems[0].id);
      })
      .catch(() => {
        if (alive) setError("We couldn't load your family files. Check your connection and try again.");
      })
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const applyCategorySplit = useCallback((cat: ObligationCategory, splits: CategorySplitsResponse | null) => {
    if (!splits || !splits.split_locked) {
      setSplitFromAgreement(false);
      return;
    }
    // Check category-specific split first, then global
    if (cat in splits.category_splits) {
      setPetitionerPercentage(splits.category_splits[cat]);
      setSplitFromAgreement(true);
    } else if (splits.global_parent_a_percentage !== null) {
      setPetitionerPercentage(splits.global_parent_a_percentage);
      setSplitFromAgreement(true);
    } else {
      setSplitFromAgreement(false);
    }
  }, []);

  // Load category splits when a family file is selected
  const selectedItem = items.find(i => i.id === selectedCaseId);
  const selectedIsFamilyFile = selectedItem?.type === 'family_file';
  useEffect(() => {
    if (!selectedCaseId || !selectedIsFamilyFile) return;
    let alive = true;
    clearfundAPI.getCategorySplits(selectedCaseId)
      .then(splits => {
        if (!alive) return;
        setLoadedSplits({ id: selectedCaseId, splits });
        // Apply initial category split
        applyCategorySplit(category, splits);
      })
      .catch(() => {
        if (alive) setLoadedSplits(null);
      });
    return () => {
      alive = false;
    };
    // Only refetch when the selected family file changes, not when the category does.
  }, [selectedCaseId, selectedIsFamilyFile, applyCategorySplit]);

  const handleCategoryChange = (cat: ObligationCategory) => {
    setCategory(cat);
    applyCategorySplit(cat, categorySplits);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedCaseId) {
      setError('Choose a family file for this expense.');
      return;
    }

    if (!title.trim()) {
      setError('Enter a title for this expense.');
      return;
    }

    const amount = parseFloat(totalAmount);
    if (isNaN(amount) || amount <= 0) {
      setError('Enter an amount above $0.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const data: CreateObligationRequest = {
        case_id: selectedCaseId,
        source_type: 'request',
        purpose_category: category,
        title: title.trim(),
        description: description.trim() || undefined,
        total_amount: amount.toFixed(2),  // Send as string with 2 decimal places
        petitioner_percentage: petitionerPercentage,
        due_date: dueDate || undefined,
        verification_required: verificationRequired,
        receipt_required: receiptRequired,
        notes: notes.trim() || undefined,
        include_attestation: includeAttestation,
        attestation_text: includeAttestation ? attestationText.trim() : undefined,
      };

      const obligation = await clearfundAPI.createObligation(data);
      trackExpenseSubmitted();
      router.push(`/payments/${obligation.id}`);
    } catch {
      setError("We couldn't add this expense. Check the details and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!user) {
    router.push('/login');
    return null;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center" role="status">
        <div className="text-center">
          <div aria-hidden="true" className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" />
          <p className="mt-4 text-muted-foreground font-medium">Loading your family files…</p>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8">
          <div className="bg-card rounded-2xl border border-border p-8 text-center">
            <div aria-hidden="true" className="w-14 h-14 bg-muted rounded-2xl flex items-center justify-center mx-auto mb-4">
              <DollarSign className="h-7 w-7 text-muted-foreground" />
            </div>
            <h2 className="text-2xl font-semibold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>No active family files</h2>
            <p className="text-muted-foreground mb-6 font-medium">
              Shared expenses belong to a family file. Once you have an active one, you can add expenses here.
            </p>
            <Link href="/family-files" className={buttonVariants()}>
              Go to family files
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const respondentPercentage = 100 - petitionerPercentage;
  const amount = parseFloat(totalAmount) || 0;
  const petitionerShare = (amount * petitionerPercentage) / 100;
  const respondentShare = amount - petitionerShare;

  // Name the two sides from the reader's point of view when we know who Parent A is.
  const youArePetitioner = selectedItem?.parentAId ? selectedItem.parentAId === user.id : null;
  const petitionerLabel = youArePetitioner === null ? 'Parent A' : youArePetitioner ? 'You' : 'The other parent';
  const respondentLabel = youArePetitioner === null ? 'Parent B' : youArePetitioner ? 'The other parent' : 'You';
  const categoryLabel = categories.find(c => c.value === category)?.label;

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      {/* Header */}
      <div className="bg-card border-b border-border">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-4">
          <Link
            href="/payments"
            className="inline-flex min-h-11 items-center text-muted-foreground hover:text-[var(--portal-primary)] mb-2 transition-colors font-medium"
          >
            <ArrowLeft className="h-4 w-4 mr-1" aria-hidden="true" />
            Back to ClearFund
          </Link>
          <h1 className="text-2xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            New shared expense
          </h1>
          <p className="text-muted-foreground mt-1 font-medium">
            Add an expense for your kids and choose how it&apos;s split with the other parent.
          </p>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 pb-32">
        {error && (
          <div role="alert" className="mb-4 bg-cg-error-subtle border border-cg-error/30 text-cg-error-dark px-4 py-3 rounded-2xl flex items-center gap-2">
            <AlertCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
            <span className="font-medium">{error}</span>
          </div>
        )}

        {/* Quick Create Templates */}
        <section aria-labelledby="quick-start-heading" className="mb-6">
          <h2 id="quick-start-heading" className="text-sm font-bold text-muted-foreground mb-2 flex items-center gap-1.5">
            <Zap className="h-4 w-4 text-cg-amber" aria-hidden="true" />
            Quick start
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setCategory(tpl.category);
                  setTitle(tpl.titlePrefix);
                  setReceiptRequired(tpl.receiptRequired);
                  setVerificationRequired(tpl.verificationRequired);
                  applyCategorySplit(tpl.category, categorySplits);
                }}
                className="flex min-h-11 flex-col items-center gap-1.5 p-3 bg-card rounded-xl border border-border hover:border-[var(--portal-primary)]/40 transition-colors"
              >
                <tpl.icon className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
                <span className="text-sm font-bold text-foreground text-center">{tpl.label}</span>
              </button>
            ))}
          </div>
        </section>

        <form onSubmit={handleSubmit}>
          <div className="bg-card rounded-2xl border border-border p-4 sm:p-6">
            <div className="space-y-6">
              {/* Case/Family File Selection */}
              {items.length > 1 && (
                <div>
                  <label htmlFor="expense-family-file" className={labelClass}>
                    Family file
                  </label>
                  <select
                    id="expense-family-file"
                    value={selectedCaseId}
                    onChange={(e) => setSelectedCaseId(e.target.value)}
                    className={inputClass}
                    required
                  >
                    {items.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.name} {item.type === 'family_file' ? '(Family file)' : '(Case)'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Title */}
              <div>
                <label htmlFor="expense-title" className={labelClass}>
                  Title <span className="font-normal text-muted-foreground">(required)</span>
                </label>
                <input
                  id="expense-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Emma's dental visit"
                  className={inputClass}
                  required
                  maxLength={200}
                />
              </div>

              {/* Category */}
              <fieldset>
                <legend className={labelClass}>
                  Category <span className="font-normal text-muted-foreground">(required)</span>
                </legend>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {categories.map((cat) => {
                    const hasCategorySplit = categorySplits?.split_locked && cat.value in (categorySplits?.category_splits || {});
                    const selected = category === cat.value;
                    return (
                      <button
                        key={cat.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleCategoryChange(cat.value)}
                        className={`p-3 rounded-xl border-2 text-left transition-colors relative ${
                          selected
                            ? 'border-[var(--portal-primary)] bg-cg-sage-subtle'
                            : 'border-border hover:border-[var(--portal-primary)]/30 bg-card'
                        }`}
                      >
                        <p className={`font-bold text-sm ${selected ? 'text-[var(--portal-primary)]' : 'text-foreground'}`}>{cat.label}</p>
                        <p className="text-sm text-muted-foreground mt-0.5 font-medium">{cat.description}</p>
                        {hasCategorySplit && (
                          <>
                            <span aria-hidden="true" className="absolute top-1.5 right-1.5 w-2 h-2 bg-cg-sage rounded-full" title="Split set in your agreement" />
                            <span className="sr-only">(split set in your agreement)</span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Amount */}
              <div>
                <label htmlFor="expense-amount" className={labelClass}>
                  Total amount in dollars <span className="font-normal text-muted-foreground">(required)</span>
                </label>
                <div className="relative">
                  <span aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-bold">$</span>
                  <input
                    id="expense-amount"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="0.00"
                    className={`${inputClass} pl-8`}
                    required
                  />
                </div>
              </div>

              {/* Split Percentage */}
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <label htmlFor="expense-split" className="block text-sm font-bold text-foreground">
                    Cost split
                  </label>
                  {splitFromAgreement && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-cg-sage-subtle text-cg-sage-dark text-sm font-bold rounded-lg">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      From your agreement
                    </span>
                  )}
                </div>
                {splitFromAgreement && categorySplits && (
                  <p className="text-sm text-cg-sage-dark mb-2 font-medium">
                    Your agreement sets {petitionerPercentage}/{respondentPercentage} for {categoryLabel?.toLowerCase()} expenses.
                  </p>
                )}
                <input
                  id="expense-split"
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={petitionerPercentage}
                  aria-valuetext={`${petitionerLabel} ${petitionerPercentage}%, ${respondentLabel.toLowerCase()} ${respondentPercentage}%`}
                  onChange={(e) => {
                    setPetitionerPercentage(parseInt(e.target.value));
                    if (splitFromAgreement) setSplitFromAgreement(false);
                  }}
                  className="w-full min-h-11 accent-[var(--portal-primary)]"
                />
                <div className="flex justify-between text-sm text-muted-foreground mt-1 font-medium" aria-hidden="true">
                  <span>{petitionerLabel}: {petitionerPercentage}%</span>
                  <span>{respondentLabel}: {respondentPercentage}%</span>
                </div>
                {amount > 0 && (
                  <p className="flex flex-wrap justify-between gap-2 text-sm mt-2 p-3 bg-muted rounded-xl border border-border">
                    <span className="text-foreground font-bold">{petitionerLabel} {petitionerLabel === 'You' ? 'pay' : 'pays'} ${petitionerShare.toFixed(2)}</span>
                    <span className="text-foreground font-bold">{respondentLabel} {respondentLabel === 'You' ? 'pay' : 'pays'} ${respondentShare.toFixed(2)}</span>
                  </p>
                )}
              </div>

              {/* Due Date */}
              <div>
                <label htmlFor="expense-due-date" className={labelClass}>
                  Due date
                </label>
                <input
                  id="expense-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={inputClass}
                />
              </div>

              {/* Description */}
              <div>
                <label htmlFor="expense-description" className={labelClass}>
                  Description
                </label>
                <textarea
                  id="expense-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What the expense is for"
                  rows={3}
                  className={`${inputClass} resize-none`}
                  maxLength={2000}
                />
              </div>

              {/* Requirements */}
              <fieldset className="space-y-3">
                <legend className={labelClass}>
                  Requirements
                </legend>
                <label className="flex items-center gap-3 cursor-pointer p-3 min-h-11 bg-muted rounded-xl border border-border hover:border-[var(--portal-primary)]/30 transition-colors">
                  <input
                    type="checkbox"
                    checked={verificationRequired}
                    onChange={(e) => setVerificationRequired(e.target.checked)}
                    className="w-5 h-5 rounded border-border accent-[var(--portal-primary)]"
                  />
                  <span className="text-sm text-foreground font-medium">Require verification (proof of payment)</span>
                </label>
                <label className="flex items-center gap-3 cursor-pointer p-3 min-h-11 bg-muted rounded-xl border border-border hover:border-[var(--portal-primary)]/30 transition-colors">
                  <input
                    type="checkbox"
                    checked={receiptRequired}
                    onChange={(e) => setReceiptRequired(e.target.checked)}
                    className="w-5 h-5 rounded border-border accent-[var(--portal-primary)]"
                  />
                  <span className="text-sm text-foreground font-medium">Require a receipt</span>
                </label>
              </fieldset>

              {/* Attestation */}
              <div className="space-y-3">
                <label className="flex items-center gap-3 cursor-pointer p-3 bg-muted rounded-xl border border-border hover:border-[var(--portal-primary)]/30 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeAttestation}
                    aria-describedby="expense-attestation-help"
                    onChange={(e) => {
                      setIncludeAttestation(e.target.checked);
                      if (e.target.checked && !attestationText) {
                        setAttestationText(
                          `I attest that these funds will be used exclusively for: ${title || '[expense title]'} (${categoryLabel || category}). I understand this is a legal record and commit to providing documentation upon request.`
                        );
                      }
                    }}
                    className="w-5 h-5 rounded border-border accent-[var(--portal-primary)]"
                  />
                  <div className="flex-1">
                    <span className="text-sm text-foreground font-bold flex items-center gap-1.5">
                      <Shield className="h-4 w-4 text-[var(--portal-primary)]" aria-hidden="true" />
                      Include a sworn statement
                    </span>
                    <p id="expense-attestation-help" className="text-sm text-muted-foreground mt-0.5">
                      Adds a signed statement to the record saying how the money will be used.
                    </p>
                  </div>
                </label>
                {includeAttestation && (
                  <div>
                    <label htmlFor="expense-attestation" className={labelClass}>
                      Sworn statement
                    </label>
                    <textarea
                      id="expense-attestation"
                      value={attestationText}
                      onChange={(e) => setAttestationText(e.target.value)}
                      placeholder="I attest that these funds will be used for..."
                      rows={3}
                      className={`${inputClass} resize-none text-sm`}
                      maxLength={5000}
                    />
                  </div>
                )}
              </div>

              {/* Notes */}
              <div>
                <label htmlFor="expense-notes" className={labelClass}>
                  Notes <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <textarea
                  id="expense-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Anything the other parent should know"
                  rows={2}
                  className={`${inputClass} resize-none`}
                  maxLength={2000}
                />
              </div>
            </div>
          </div>

          {/* Submit */}
          <div className="flex gap-3 mt-6">
            <Link href="/payments" className={buttonVariants({ variant: 'outline', className: 'flex-1' })}>
              Cancel
            </Link>
            <Button type="submit" disabled={isSubmitting} className="flex-1">
              {isSubmitting ? 'Adding expense…' : 'Add expense'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function NewExpensePage() {
  return (
    <ProtectedRoute>
      <NewExpenseContent />
    </ProtectedRoute>
  );
}
