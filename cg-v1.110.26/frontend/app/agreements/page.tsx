'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Navigation } from '@/components/navigation';
import { familyFilesAPI, agreementsAPI, quickAccordsAPI, FamilyFileDetail, QuickAccord, APIError } from '@/lib/api';
import { trackAgreementCreated } from '@/lib/analytics';
import { ProtectedRoute } from '@/components/protected-route';
import { CourtOrderEntryCard } from '@/components/court-order/court-order-entry-card';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import { courtOrderAPI } from '@/lib/court-order-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  FolderOpen,
  FileText,
  Plus,
  Scale,
  Lock,
  Sparkles,
  ChevronRight,
  CheckCircle,
  Clock,
  AlertCircle,
  FileSignature,
  Loader2,
  ChevronLeft,
  Handshake,
  Users,
  ArrowLeft,
} from 'lucide-react';

interface FamilyFileAgreement {
  id: string;
  agreement_number?: string;
  title: string;
  agreement_type?: string;
  version: number;
  status: string;
  petitioner_approved?: boolean;
  respondent_approved?: boolean;
  effective_date?: string;
  created_at: string;
}

interface FamilyFileWithAgreements extends FamilyFileDetail {
  agreements?: FamilyFileAgreement[];
}

/**
 * SharedCare Agreements - Legal Document Management
 *
 * Design Philosophy: Professional, trustworthy, organized
 * - Clear status indicators with contextual colors
 * - Clean card-based layout for easy scanning
 * - Prominent ARIA vs Wizard choice
 */

/* =============================================================================
   HELPER COMPONENTS
   ============================================================================= */

function FamilyFileCard({
  familyFile,
  isSelected,
  onSelect,
}: {
  familyFile: FamilyFileWithAgreements;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={`
        w-full min-h-11 text-left p-4 rounded-xl transition-colors duration-200
        ${isSelected
          ? 'bg-cg-sage-subtle border-2 border-[var(--portal-primary)]'
          : 'bg-card border-2 border-border hover:border-[var(--portal-border-hover)]'
        }
      `}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <FolderOpen
            className={`h-5 w-5 flex-shrink-0 ${isSelected ? 'text-[var(--portal-primary)]' : 'text-muted-foreground'}`}
            aria-hidden="true"
          />
          <div>
            <p className={`font-semibold ${isSelected ? 'text-[var(--portal-primary)]' : 'text-foreground'}`}>
              {familyFile.title}
            </p>
            <p className="text-sm text-muted-foreground">{familyFile.family_file_number}</p>
          </div>
        </div>
        {familyFile.has_court_case && (
          <span className="px-2 py-1 bg-cg-amber-subtle text-cg-amber-dark text-xs font-semibold rounded-full flex items-center gap-1">
            <Scale className="h-3 w-3" aria-hidden="true" />
            Court
          </span>
        )}
      </div>
    </button>
  );
}

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { icon: React.ReactNode; className: string; label: string }> = {
    active: {
      icon: <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle',
      label: 'Active',
    },
    approved: {
      icon: <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle',
      label: 'Approved',
    },
    pending_approval: {
      icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
      label: 'Waiting for approval',
    },
    draft: {
      icon: <FileText className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-muted text-foreground border-border',
      label: 'Draft',
    },
    rejected: {
      icon: <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-error-subtle text-cg-error-dark border-cg-error-subtle',
      label: 'Not approved',
    },
    expired: {
      icon: <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
      label: 'Expired',
    },
  };

  const { icon, className, label } = config[status] || config.draft;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 text-sm font-semibold rounded-full border whitespace-nowrap ${className}`}
    >
      {icon}
      {label}
    </span>
  );
}

function AgreementCard({
  agreement,
  onClick,
}: {
  agreement: FamilyFileAgreement;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="
        w-full text-left bg-card border-2 border-border rounded-2xl p-5
        hover:border-[var(--portal-primary)]/40 transition-colors duration-200
        group
      "
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <FileSignature className="h-6 w-6 mt-0.5 text-[var(--portal-primary)] flex-shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-foreground truncate group-hover:text-[var(--portal-primary)] transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>
              {agreement.title}
            </h3>
            <p className="text-sm text-muted-foreground mt-0.5 font-medium">
              {agreement.agreement_number} • Version {agreement.version}
            </p>
          </div>
        </div>
        <StatusBadge status={agreement.status} />
      </div>

      {/* Details */}
      <div className="pl-9">
        <p className="text-sm text-muted-foreground font-medium">
          Created {new Date(agreement.created_at).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}
        </p>

        {/* Pending Approval Status */}
        {agreement.status === 'pending_approval' && (
          <div className="mt-3 p-3 bg-cg-amber-subtle rounded-xl border-2 border-cg-amber-subtle">
            <p className="text-sm font-bold text-cg-amber-dark mb-2">Waiting for approval</p>
            <div className="flex gap-4 text-sm text-cg-amber-dark">
              <span className="flex items-center gap-1.5 font-medium">
                {agreement.petitioner_approved ? (
                  <CheckCircle className="h-3.5 w-3.5 text-cg-sage-dark" aria-hidden="true" />
                ) : (
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-current" aria-hidden="true" />
                )}
                Parent A
                <span className="sr-only">{agreement.petitioner_approved ? 'approved' : 'not yet approved'}</span>
              </span>
              <span className="flex items-center gap-1.5 font-medium">
                {agreement.respondent_approved ? (
                  <CheckCircle className="h-3.5 w-3.5 text-cg-sage-dark" aria-hidden="true" />
                ) : (
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-current" aria-hidden="true" />
                )}
                Parent B
                <span className="sr-only">{agreement.respondent_approved ? 'approved' : 'not yet approved'}</span>
              </span>
            </div>
          </div>
        )}

        {/* Active/Approved Status */}
        {(agreement.status === 'approved' || agreement.status === 'active') &&
          agreement.effective_date && (
            <div className="mt-3 p-3 bg-cg-sage-subtle rounded-xl border-2 border-cg-sage-subtle">
              <p className="text-sm text-cg-sage-dark">
                <span className="font-bold">Effective:</span>{' '}
                {new Date(agreement.effective_date).toLocaleDateString('en-US', {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </p>
            </div>
          )}
      </div>

      {/* Footer */}
      <div className="mt-4 pt-3 border-t-2 border-border flex items-center justify-between">
        <span className="text-sm text-muted-foreground font-medium">View agreement</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-[var(--portal-primary)] transition-colors" aria-hidden="true" />
      </div>
    </button>
  );
}

function EmptyAgreementsState({
  canCreate,
  onCreate,
}: {
  canCreate: boolean;
  onCreate: () => void;
}) {
  return (
    <div className="text-center py-16 px-6">
      <FileSignature className="h-10 w-10 mx-auto mb-6 text-[var(--portal-primary)]" aria-hidden="true" />
      <h3 className="text-xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
        No agreements yet
      </h3>
      <p className="text-muted-foreground font-medium mb-8 max-w-sm mx-auto leading-relaxed">
        Your SharedCare Agreements will show up here. An agreement sets clear guidelines that you and the other parent both approve.
      </p>
      {canCreate && (
        <Button type="button" onClick={onCreate}>
          <Plus aria-hidden="true" />
          Create your first agreement
        </Button>
      )}
    </div>
  );
}

function QuickAccordCard({
  quickAccord,
  onClick,
}: {
  quickAccord: QuickAccord;
  onClick: () => void;
}) {
  const categoryLabels: Record<string, string> = {
    travel: 'Travel',
    schedule_swap: 'Schedule swap',
    special_event: 'Special event',
    overnight: 'Overnight',
    expense: 'Expense',
    other: 'Other',
  };

  const categoryColors: Record<string, string> = {
    travel: 'bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle',
    schedule_swap: 'bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle',
    special_event: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
    overnight: 'bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-subtle',
    expense: 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle',
    other: 'bg-muted text-foreground border-border',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="
        w-full text-left bg-card border-2 border-border rounded-2xl p-5
        hover:border-cg-amber transition-colors duration-200
        group
      "
    >
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <Handshake className="h-6 w-6 mt-0.5 text-cg-amber-dark flex-shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-foreground truncate group-hover:text-cg-amber-dark transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>
              {quickAccord.title}
            </h3>
            <p className="text-sm text-muted-foreground mt-0.5 font-medium">
              {quickAccord.accord_number}
            </p>
          </div>
        </div>
        <StatusBadge status={quickAccord.status} />
      </div>

      <div className="pl-9">
        <div className="flex flex-wrap gap-2 mb-2">
          <span className={`px-2.5 py-0.5 text-sm font-semibold rounded-full border ${categoryColors[quickAccord.purpose_category] || categoryColors.other}`}>
            {categoryLabels[quickAccord.purpose_category] || 'Other'}
          </span>
          {quickAccord.event_date && (
            <span className="text-sm text-muted-foreground font-medium">
              {new Date(quickAccord.event_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
          )}
          {quickAccord.has_shared_expense && (
            <span className="px-2 py-0.5 bg-cg-sage-subtle text-cg-sage-dark text-sm font-semibold rounded-full border border-cg-sage-subtle">
              Shared expense
            </span>
          )}
        </div>
        {quickAccord.purpose_description && (
          <p className="text-sm text-muted-foreground font-medium line-clamp-2">{quickAccord.purpose_description}</p>
        )}
      </div>

      <div className="mt-4 pt-3 border-t-2 border-border flex items-center justify-between">
        <span className="text-sm text-muted-foreground font-medium">View QuickAccord</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-cg-amber-dark transition-colors" aria-hidden="true" />
      </div>
    </button>
  );
}

type BuilderChoice = 'aria' | 'wizard' | 'direct';

function BuilderChoiceModal({
  isOpen,
  isCreating,
  onClose,
  onSelectBuilder,
}: {
  isOpen: boolean;
  isCreating: boolean;
  onClose: () => void;
  onSelectBuilder: (agreementVersion: string, builder: BuilderChoice) => void;
}) {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isCreating) onClose();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-0 gap-0 bg-card border-2 border-border">
        {/* Content mounts fresh each time the dialog opens, so step state resets. */}
        <BuilderChoiceBody isCreating={isCreating} onClose={onClose} onSelectBuilder={onSelectBuilder} />
      </DialogContent>
    </Dialog>
  );
}

function BuilderChoiceBody({
  isCreating,
  onClose,
  onSelectBuilder,
}: {
  isCreating: boolean;
  onClose: () => void;
  onSelectBuilder: (agreementVersion: string, builder: BuilderChoice) => void;
}) {
  const [step, setStep] = useState<'type' | 'builder'>('type');
  const [selectedType, setSelectedType] = useState<string | null>(null);

  const tierCards = [
    {
      id: 'good_faith',
      title: 'Good Faith',
      icon: Handshake,
      description: 'A simple mutual agreement. You and the other parent both commit to working together for your children. No detailed sections to complete.',
      tag: 'Quick start',
      tagClass: 'bg-cg-slate-subtle text-cg-slate-dark',
    },
    {
      id: 'co-operative',
      title: 'Co-Operative',
      icon: Users,
      description: '7 key sections covering parenting time, handoffs, expenses and communication. Events and shared expenses are set up for you.',
      tag: 'Recommended',
      tagClass: 'bg-cg-sage-subtle text-cg-sage-dark',
      recommended: true,
    },
    {
      id: 'comprehensive',
      title: 'Comprehensive',
      icon: FileText,
      description: '18 detailed sections for high-conflict or court-ordered situations. Covers holidays, birthdays, vacations, school breaks, healthcare and more.',
      tag: 'Most detailed',
      tagClass: 'bg-cg-slate-subtle text-cg-slate-dark',
    },
  ];

  const handleTypeSelect = (typeId: string) => {
    setSelectedType(typeId);
    if (typeId === 'good_faith') {
      // Good Faith goes directly to detail page — no builder step
      onSelectBuilder('good_faith', 'direct');
    } else {
      setStep('builder');
    }
  };

  return (
    <>
      {/* Header */}
      <DialogHeader className="p-6 pr-14 border-b-2 border-border text-left">
        <div className="flex items-center gap-3">
          {step === 'builder' && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Back to agreement types"
              onClick={() => { setStep('type'); setSelectedType(null); }}
            >
              <ArrowLeft className="text-muted-foreground" aria-hidden="true" />
            </Button>
          )}
          <div>
            <DialogTitle className="text-2xl font-bold text-foreground leading-tight" style={{ fontFamily: 'var(--font-serif)' }}>
              {step === 'type' ? 'Choose an agreement type' : 'Choose how to build it'}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground font-medium mt-1 text-base">
              {step === 'type'
                ? 'Pick how much detail your parenting agreement needs'
                : `Building a ${selectedType === 'co-operative' ? 'Co-Operative' : 'Comprehensive'} agreement`
              }
            </DialogDescription>
          </div>
        </div>
        {/* Step indicator */}
        <div className="flex items-center gap-2 mt-4" aria-hidden="true">
          <div className={`h-1.5 flex-1 rounded-full ${step === 'type' ? 'bg-[var(--portal-primary)]' : 'bg-[var(--portal-primary)]/30'}`} />
          <div className={`h-1.5 flex-1 rounded-full ${step === 'builder' ? 'bg-[var(--portal-primary)]' : 'bg-border'}`} />
        </div>
        <p className="sr-only">Step {step === 'type' ? 1 : 2} of 2</p>
      </DialogHeader>

      {/* Step 1: Choose Agreement Type */}
      {step === 'type' && (
        <div className="p-6 space-y-4">
          {tierCards.map((tier) => {
            const Icon = tier.icon;
            return (
              <button
                type="button"
                key={tier.id}
                onClick={() => handleTypeSelect(tier.id)}
                disabled={isCreating}
                className={`
                  w-full text-left p-5 rounded-2xl transition-colors duration-200
                  disabled:opacity-50 disabled:cursor-not-allowed group
                  ${tier.recommended
                    ? 'border-2 border-cg-sage bg-cg-sage/5 hover:bg-cg-sage/10'
                    : 'border-2 border-border hover:border-[var(--portal-primary)]/50 hover:bg-[var(--portal-primary)]/5'
                  }
                `}
              >
                <div className="flex items-start gap-4">
                  <Icon
                    className={`h-7 w-7 mt-0.5 flex-shrink-0 ${tier.recommended ? 'text-cg-sage' : 'text-cg-slate'}`}
                    aria-hidden="true"
                  />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <h3 className="font-bold text-foreground group-hover:text-[var(--portal-primary)] transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>
                        {tier.title}
                      </h3>
                      <span className={`px-2.5 py-0.5 text-sm font-bold rounded-full ${tier.tagClass}`}>
                        {tier.tag}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground font-medium leading-relaxed">
                      {tier.description}
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-[var(--portal-primary)] transition-colors flex-shrink-0 mt-4" aria-hidden="true" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Step 2: Choose Builder (for co-operative and comprehensive) */}
      {step === 'builder' && (
        <div className="p-6 space-y-4">
          {/* Talk with ARIA */}
          <button
            type="button"
            onClick={() => selectedType && onSelectBuilder(selectedType, 'aria')}
            disabled={isCreating}
            className="
              w-full text-left p-5 border-2 border-cg-amber-subtle rounded-2xl
              hover:border-cg-amber hover:bg-cg-amber-subtle
              transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed
              group
            "
          >
            <div className="flex items-start gap-4">
              <Sparkles className="h-7 w-7 mt-0.5 text-cg-amber flex-shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <h3 className="font-bold text-foreground group-hover:text-cg-amber-dark transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>
                    Talk with ARIA
                  </h3>
                  <span className="px-2.5 py-0.5 bg-cg-amber-subtle text-cg-amber-dark text-sm font-bold rounded-full">
                    Recommended
                  </span>
                </div>
                <p className="text-sm text-muted-foreground font-medium leading-relaxed">
                  Describe your custody arrangement in your own words. ARIA asks follow-up questions and builds your agreement from the conversation.
                </p>
                <div className="flex flex-wrap gap-2 mt-3">
                  <span className="px-2.5 py-1 bg-cg-amber-subtle text-cg-amber-dark text-sm font-bold rounded-full">
                    Conversational
                  </span>
                  <span className="px-2.5 py-1 bg-cg-amber-subtle text-cg-amber-dark text-sm font-bold rounded-full">
                    Guided
                  </span>
                  <span className="px-2.5 py-1 bg-cg-amber-subtle text-cg-amber-dark text-sm font-bold rounded-full">
                    AI-assisted
                  </span>
                </div>
              </div>
            </div>
          </button>

          {/* Fill Out a Form */}
          <button
            type="button"
            onClick={() => selectedType && onSelectBuilder(selectedType, 'wizard')}
            disabled={isCreating}
            className="
              w-full text-left p-5 border-2 border-border rounded-2xl
              hover:border-[var(--portal-primary)]/50 hover:bg-[var(--portal-primary)]/5
              transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed
              group
            "
          >
            <div className="flex items-start gap-4">
              <FileText className="h-7 w-7 mt-0.5 text-[var(--portal-primary)] flex-shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <h3 className="font-bold text-foreground group-hover:text-[var(--portal-primary)] transition-colors mb-1" style={{ fontFamily: 'var(--font-serif)' }}>
                  Fill out a form
                </h3>
                <p className="text-sm text-muted-foreground font-medium leading-relaxed">
                  {selectedType === 'co-operative'
                    ? 'Fill out a structured 7-section form covering custody, schedules, handoffs and more.'
                    : 'Fill out a detailed 18-section form covering every part of your parenting arrangement.'
                  }
                </p>
                <div className="flex flex-wrap gap-2 mt-3">
                  <span className="px-2.5 py-1 bg-[var(--portal-primary)]/10 text-[var(--portal-primary)] text-sm font-bold rounded-full">
                    Structured
                  </span>
                  <span className="px-2.5 py-1 bg-[var(--portal-primary)]/10 text-[var(--portal-primary)] text-sm font-bold rounded-full">
                    {selectedType === 'co-operative' ? '7 sections' : '18 sections'}
                  </span>
                </div>
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Footer */}
      <div className="p-6 border-t-2 border-border bg-muted rounded-b-[var(--portal-radius-lg)]">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isCreating}
          className="w-full bg-card"
        >
          Cancel
        </Button>
      </div>
    </>
  );
}

/* =============================================================================
   MAIN COMPONENT
   ============================================================================= */

function is404(err: unknown): boolean {
  return err instanceof APIError && err.status === 404;
}

function AgreementsListContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [familyFiles, setFamilyFiles] = useState<FamilyFileWithAgreements[]>([]);
  const [selectedFamilyFile, setSelectedFamilyFile] = useState<FamilyFileWithAgreements | null>(null);
  const [isLoadingFamilyFiles, setIsLoadingFamilyFiles] = useState(true);
  const [isLoadingAgreements, setIsLoadingAgreements] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBuilderChoice, setShowBuilderChoice] = useState(false);
  const [isCreatingAgreement, setIsCreatingAgreement] = useState(false);
  const [activeTab, setActiveTab] = useState<'agreements' | 'quickaccords'>('agreements');
  const [quickAccords, setQuickAccords] = useState<QuickAccord[]>([]);
  const [isLoadingQuickAccords, setIsLoadingQuickAccords] = useState(false);

  // Get familyFileId from URL if present
  const urlFamilyFileId = searchParams.get('familyFileId');

  // Court-order agreements open their review page (agreement id -> upload id).
  const selectedId = selectedFamilyFile?.id ?? null;
  const { isOn } = useFamilyFeatures(selectedId);
  const scheduleV2 = isOn('schedule_v2');
  const [courtOrderUploads, setCourtOrderUploads] = useState<{ familyFileId: string; map: Record<string, string> } | null>(null);
  useEffect(() => {
    if (!selectedId || !scheduleV2) return;
    let alive = true;
    courtOrderAPI
      .list(selectedId)
      .then((items) => {
        if (!alive) return;
        const map: Record<string, string> = {};
        for (const it of items) if (it.agreement_id) map[it.agreement_id] = it.upload_id;
        setCourtOrderUploads({ familyFileId: selectedId, map });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [selectedId, scheduleV2]);
  const uploadForAgreement = (agreementId: string) =>
    scheduleV2 && courtOrderUploads?.familyFileId === selectedId ? courtOrderUploads.map[agreementId] : undefined;

  const loadAgreements = useCallback(async (familyFileId: string) => {
    try {
      setIsLoadingAgreements(true);
      setError(null);

      const data = await agreementsAPI.listForFamilyFile(familyFileId);
      setSelectedFamilyFile((prev) =>
        prev ? { ...prev, agreements: data.items as FamilyFileAgreement[] } : null
      );
    } catch (err: unknown) {
      console.error('Failed to load agreements:', err);
      if (!is404(err)) {
        setError("We couldn't load your agreements. Check your connection and try again.");
      }
    } finally {
      setIsLoadingAgreements(false);
    }
  }, []);

  const loadQuickAccords = useCallback(async (familyFileId: string) => {
    try {
      setIsLoadingQuickAccords(true);
      const data = await quickAccordsAPI.list(familyFileId);
      setQuickAccords(data.items || []);
    } catch (err: unknown) {
      console.error('Failed to load quick accords:', err);
      setQuickAccords([]);
    } finally {
      setIsLoadingQuickAccords(false);
    }
  }, []);

  const handleSelectFamilyFile = useCallback(
    async (familyFile: FamilyFileWithAgreements) => {
      setSelectedFamilyFile(familyFile);
      await Promise.all([loadAgreements(familyFile.id), loadQuickAccords(familyFile.id)]);
    },
    [loadAgreements, loadQuickAccords],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await familyFilesAPI.list();
        if (!alive) return;
        setError(null);
        const activeFiles = data.items.filter((ff) => ff.status === 'active');
        setFamilyFiles(activeFiles as FamilyFileWithAgreements[]);

        if (activeFiles.length > 0) {
          // Check if there's a familyFileId in the URL and select that one
          let fileToSelect = activeFiles[0] as FamilyFileWithAgreements;

          if (urlFamilyFileId) {
            const matchingFile = activeFiles.find((ff) => ff.id === urlFamilyFileId);
            if (matchingFile) {
              fileToSelect = matchingFile as FamilyFileWithAgreements;
            }
          }

          handleSelectFamilyFile(fileToSelect);
        }
      } catch (err: unknown) {
        console.error('Failed to load family files:', err);
        if (alive) setError("We couldn't load your family files. Check your connection and try again.");
      } finally {
        if (alive) setIsLoadingFamilyFiles(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [urlFamilyFileId, handleSelectFamilyFile]);

  const createAgreementWithBuilder = async (agreementVersion: string, builder: BuilderChoice) => {
    if (!selectedFamilyFile) return;

    try {
      setIsCreatingAgreement(true);
      setShowBuilderChoice(false);

      const newAgreement = await agreementsAPI.createForFamilyFile(selectedFamilyFile.id, {
        title: 'SharedCare Agreement',
        agreement_version: agreementVersion,
      });

      trackAgreementCreated();

      if (builder === 'direct') {
        // Good Faith — go straight to detail/acceptance page
        router.push(`/agreements/${newAgreement.id}`);
      } else if (builder === 'aria') {
        router.push(`/agreements/${newAgreement.id}/aria`);
      } else {
        // Wizard — co-operative uses builder-v2, comprehensive uses builder
        if (agreementVersion === 'co-operative') {
          router.push(`/agreements/${newAgreement.id}/builder-v2`);
        } else {
          router.push(`/agreements/${newAgreement.id}/builder`);
        }
      }
    } catch (err: unknown) {
      console.error('Failed to create agreement:', err);
      setError("We couldn't create the agreement. Try again in a moment.");
      setIsCreatingAgreement(false);
    }
  };

  const canCreateAgreement = selectedFamilyFile && !selectedFamilyFile.has_court_case;

  return (
    <div className="min-h-screen bg-background pb-20 lg:pb-0">
      <Navigation />

      {/* Page Header */}
      <header className="border-b-2 border-border bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center gap-4">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => router.push('/dashboard')}
              className="bg-card shadow-none"
              aria-label="Back to dashboard"
            >
              <ChevronLeft className="text-muted-foreground" aria-hidden="true" />
            </Button>
            <FileSignature className="h-7 w-7 text-[var(--portal-primary)] flex-shrink-0" aria-hidden="true" />
            <div>
              <h1 className="text-2xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                Agreements
              </h1>
              <p className="text-sm text-muted-foreground font-medium">
                Living documents that guide how you share parenting
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex flex-col lg:flex-row gap-6">
          {/* Sidebar - Family File Selection */}
          <div className="w-full lg:w-80 lg:flex-shrink-0">
            <div className="bg-card rounded-2xl border-2 border-border p-5 sticky top-8">
              <h2 className="font-bold text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                <FolderOpen className="h-4 w-4 text-[var(--portal-primary)]" aria-hidden="true" />
                Family files
              </h2>

              {isLoadingFamilyFiles ? (
                <div className="flex items-center justify-center py-12" role="status">
                  <div className="w-10 h-10 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin" aria-hidden="true" />
                  <span className="sr-only">Loading your family files…</span>
                </div>
              ) : familyFiles.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-sm text-muted-foreground font-medium mb-4">
                    No family files yet. Create one to start an agreement.
                  </p>
                  <Button asChild size="sm">
                    <Link href="/family-files/new">
                      <Plus aria-hidden="true" />
                      Create a family file
                    </Link>
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {familyFiles.map((familyFile) => (
                    <FamilyFileCard
                      key={familyFile.id}
                      familyFile={familyFile}
                      isSelected={selectedFamilyFile?.id === familyFile.id}
                      onSelect={() => handleSelectFamilyFile(familyFile)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Main Area - Agreements */}
          <div className="flex-1 min-w-0">
            {!selectedFamilyFile ? (
              <div className="bg-card rounded-2xl border-2 border-border">
                <div className="text-center py-16 px-6">
                  <FileText className="h-10 w-10 mx-auto mb-4 text-muted-foreground" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                    Select a family file
                  </h3>
                  <p className="text-muted-foreground font-medium">
                    Choose a family file to see and manage its agreements
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Court Case Notice */}
                {selectedFamilyFile.has_court_case && (
                  <div className="rounded-2xl border-2 border-cg-amber-subtle p-5 bg-cg-amber-subtle">
                    <div className="flex items-start gap-4">
                      <Scale className="h-6 w-6 mt-0.5 text-cg-amber flex-shrink-0" aria-hidden="true" />
                      <div>
                        <h3 className="font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Court custody case active</h3>
                        <p className="text-sm text-muted-foreground font-medium mt-1 leading-relaxed">
                          This family file has an active court custody case, so new SharedCare Agreements can&apos;t be created. Use QuickAccords for one-off arrangements.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Family File Header */}
                <div className="bg-card rounded-2xl border-2 border-border p-5">
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-4">
                    <h2 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                      {selectedFamilyFile.title}
                    </h2>
                    {activeTab === 'agreements' ? (
                      <Button
                        type="button"
                        onClick={() => setShowBuilderChoice(true)}
                        disabled={isCreatingAgreement || !canCreateAgreement}
                      >
                        {isCreatingAgreement ? (
                          <>
                            <Loader2 className="animate-spin" aria-hidden="true" />
                            Creating agreement…
                          </>
                        ) : !canCreateAgreement ? (
                          <>
                            <Lock aria-hidden="true" />
                            Creating is locked
                          </>
                        ) : (
                          <>
                            <Plus aria-hidden="true" />
                            Create agreement
                          </>
                        )}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="warning"
                        onClick={() => router.push(`/family-files/${selectedFamilyFile.id}/quick-accord/new`)}
                      >
                        <Plus aria-hidden="true" />
                        New QuickAccord
                      </Button>
                    )}
                  </div>

                  {/* Tab Toggle */}
                  <div className="flex gap-1 p-1 bg-muted rounded-xl" role="tablist" aria-label="Agreement types">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'agreements'}
                      onClick={() => setActiveTab('agreements')}
                      className={`
                        flex-1 min-h-11 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold transition-colors duration-200
                        ${activeTab === 'agreements'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                        }
                      `}
                    >
                      <FileSignature className="h-4 w-4" aria-hidden="true" />
                      SharedCare Agreements
                      {selectedFamilyFile.agreements && selectedFamilyFile.agreements.length > 0 && (
                        <span className="px-2 py-0.5 bg-[var(--portal-primary)]/10 text-[var(--portal-primary)] text-xs font-bold rounded-full">
                          {selectedFamilyFile.agreements.length}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'quickaccords'}
                      onClick={() => setActiveTab('quickaccords')}
                      className={`
                        flex-1 min-h-11 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold transition-colors duration-200
                        ${activeTab === 'quickaccords'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                        }
                      `}
                    >
                      <Handshake className="h-4 w-4" aria-hidden="true" />
                      QuickAccords
                      {quickAccords.length > 0 && (
                        <span className="px-2 py-0.5 bg-cg-amber-subtle text-cg-amber-dark text-xs font-bold rounded-full">
                          {quickAccords.length}
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                {/* SharedCare Agreements Tab */}
                {activeTab === 'agreements' && (
                  <>
                    {/* Loading State */}
                    {isLoadingAgreements && (
                      <div className="flex items-center justify-center py-16" role="status">
                        <div className="text-center">
                          <div className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" aria-hidden="true" />
                          <p className="mt-4 text-muted-foreground font-medium">Loading your agreements…</p>
                        </div>
                      </div>
                    )}

                    {/* Error State */}
                    {error && (
                      <div role="alert" className="rounded-2xl border-2 border-cg-error-subtle p-5 bg-cg-error-subtle">
                        <div className="flex items-start gap-3">
                          <AlertCircle className="h-5 w-5 mt-0.5 text-cg-error flex-shrink-0" aria-hidden="true" />
                          <div className="flex-1">
                            <p className="font-bold text-cg-error-deep" style={{ fontFamily: 'var(--font-serif)' }}>Something didn&apos;t work</p>
                            <p className="text-sm text-cg-error-dark font-medium mt-1">{error}</p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => loadAgreements(selectedFamilyFile.id)}
                              className="mt-3 bg-card border-cg-error-light text-cg-error-dark hover:bg-cg-error-subtle h-11"
                            >
                              Try again
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Empty State */}
                    {!isLoadingAgreements &&
                      !error &&
                      (!selectedFamilyFile.agreements || selectedFamilyFile.agreements.length === 0) && (
                        <div className="space-y-4">
                          <div className="bg-card rounded-2xl border-2 border-border">
                            <EmptyAgreementsState
                              canCreate={canCreateAgreement || false}
                              onCreate={() => setShowBuilderChoice(true)}
                            />
                          </div>
                          <CourtOrderEntryCard familyFileId={selectedFamilyFile.id} />
                        </div>
                      )}

                    {/* Agreements Grid */}
                    {!isLoadingAgreements &&
                      !error &&
                      selectedFamilyFile.agreements &&
                      selectedFamilyFile.agreements.length > 0 && (
                        <div className="space-y-5">
                          <CourtOrderEntryCard familyFileId={selectedFamilyFile.id} compact />
                          <div className="grid gap-5 grid-cols-1 lg:grid-cols-2">
                            {selectedFamilyFile.agreements.map((agreement) => {
                              const uploadId = uploadForAgreement(agreement.id);
                              return (
                                <AgreementCard
                                  key={agreement.id}
                                  agreement={agreement}
                                  onClick={() =>
                                    router.push(
                                      uploadId ? `/agreements/court-order/${uploadId}` : `/agreements/${agreement.id}`,
                                    )
                                  }
                                />
                              );
                            })}
                          </div>
                        </div>
                      )}
                  </>
                )}

                {/* QuickAccords Tab */}
                {activeTab === 'quickaccords' && (
                  <>
                    {isLoadingQuickAccords && (
                      <div className="flex items-center justify-center py-16" role="status">
                        <div className="text-center">
                          <div className="w-14 h-14 border-3 border-cg-amber-subtle border-t-cg-amber rounded-full animate-spin mx-auto" aria-hidden="true" />
                          <p className="mt-4 text-muted-foreground font-medium">Loading your QuickAccords…</p>
                        </div>
                      </div>
                    )}

                    {!isLoadingQuickAccords && quickAccords.length === 0 && (
                      <div className="bg-card rounded-2xl border-2 border-border">
                        <div className="text-center py-16 px-6">
                          <Handshake className="h-10 w-10 mx-auto mb-6 text-cg-amber" aria-hidden="true" />
                          <h3 className="text-xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                            No QuickAccords yet
                          </h3>
                          <p className="text-muted-foreground font-medium mb-8 max-w-sm mx-auto leading-relaxed">
                            QuickAccords you and the other parent make will show up here. They cover one-off arrangements like schedule swaps, special events or travel.
                          </p>
                          <Button
                            type="button"
                            variant="warning"
                            onClick={() => router.push(`/family-files/${selectedFamilyFile.id}/quick-accord/new`)}
                          >
                            <Plus aria-hidden="true" />
                            Create your first QuickAccord
                          </Button>
                        </div>
                      </div>
                    )}

                    {!isLoadingQuickAccords && quickAccords.length > 0 && (
                      <div className="grid gap-5 grid-cols-1 lg:grid-cols-2">
                        {quickAccords.map((qa) => (
                          <QuickAccordCard
                            key={qa.id}
                            quickAccord={qa}
                            onClick={() => router.push(`/family-files/${selectedFamilyFile.id}/quick-accord/${qa.id}`)}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Builder Choice Modal */}
        <BuilderChoiceModal
          isOpen={showBuilderChoice}
          isCreating={isCreatingAgreement}
          onClose={() => setShowBuilderChoice(false)}
          onSelectBuilder={(agreementVersion, builder) => createAgreementWithBuilder(agreementVersion, builder)}
        />
      </main>
    </div>
  );
}

export default function AgreementsListPage() {
  return (
    <ProtectedRoute>
      <AgreementsListContent />
    </ProtectedRoute>
  );
}
