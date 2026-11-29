'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { Navigation } from '@/components/navigation';
import { familyFilesAPI, agreementsAPI, quickAccordsAPI, FamilyFileDetail, QuickAccord } from '@/lib/api';
import { trackAgreementCreated } from '@/lib/analytics';
import { ProtectedRoute } from '@/components/protected-route';
import { CourtOrderEntryCard } from '@/components/court-order/court-order-entry-card';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import { courtOrderAPI } from '@/lib/court-order-api';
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
      onClick={onSelect}
      className={`
        w-full text-left p-4 rounded-xl transition-all duration-200
        ${isSelected
          ? 'bg-gradient-to-br from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5 border-2 border-[var(--portal-primary)] shadow-sm'
          : 'bg-card border-2 border-border hover:border-border hover:shadow-sm'
        }
      `}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center shadow-sm ${
              isSelected
                ? 'bg-gradient-to-br from-[var(--portal-primary)] to-cg-slate text-white'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            <FolderOpen className="h-5 w-5" />
          </div>
          <div>
            <p className={`font-semibold ${isSelected ? 'text-[var(--portal-primary)]' : 'text-foreground'}`}>
              {familyFile.title}
            </p>
            <p className="text-xs text-muted-foreground">{familyFile.family_file_number}</p>
          </div>
        </div>
        {familyFile.has_court_case && (
          <span className="px-2 py-1 bg-cg-amber-subtle text-cg-amber-dark text-xs font-semibold rounded-full flex items-center gap-1">
            <Scale className="h-3 w-3" />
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
      icon: <CheckCircle className="h-3.5 w-3.5" />,
      className: 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle',
      label: 'Active',
    },
    approved: {
      icon: <CheckCircle className="h-3.5 w-3.5" />,
      className: 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle',
      label: 'Approved',
    },
    pending_approval: {
      icon: <Clock className="h-3.5 w-3.5" />,
      className: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
      label: 'Pending Approval',
    },
    draft: {
      icon: <FileText className="h-3.5 w-3.5" />,
      className: 'bg-muted text-foreground border-border',
      label: 'Draft',
    },
    rejected: {
      icon: <AlertCircle className="h-3.5 w-3.5" />,
      className: 'bg-cg-error-subtle text-cg-error-dark border-cg-error-subtle',
      label: 'Rejected',
    },
    expired: {
      icon: <AlertCircle className="h-3.5 w-3.5" />,
      className: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
      label: 'Expired',
    },
  };

  const { icon, className, label } = config[status] || config.draft;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full border ${className}`}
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
      onClick={onClick}
      className="
        w-full text-left bg-card border-2 border-border rounded-2xl p-5 shadow-lg
        hover:shadow-xl hover:border-[var(--portal-primary)]/30 transition-all duration-300
        group
      "
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5 flex items-center justify-center flex-shrink-0 shadow-md">
            <FileSignature className="h-5 w-5 text-[var(--portal-primary)]" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-foreground truncate group-hover:text-[var(--portal-primary)] transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>
              {agreement.title}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5 font-medium">
              {agreement.agreement_number} • Version {agreement.version}
            </p>
          </div>
        </div>
        <StatusBadge status={agreement.status} />
      </div>

      {/* Details */}
      <div className="pl-[56px]">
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
            <p className="text-xs font-bold text-cg-amber-dark mb-2">Awaiting Approvals</p>
            <div className="flex gap-4 text-xs text-cg-amber-dark">
              <span className="flex items-center gap-1.5 font-medium">
                {agreement.petitioner_approved ? (
                  <CheckCircle className="h-3.5 w-3.5 text-cg-sage-dark" />
                ) : (
                  <div className="h-3.5 w-3.5 rounded-full border-2 border-current" />
                )}
                Parent A
              </span>
              <span className="flex items-center gap-1.5 font-medium">
                {agreement.respondent_approved ? (
                  <CheckCircle className="h-3.5 w-3.5 text-cg-sage-dark" />
                ) : (
                  <div className="h-3.5 w-3.5 rounded-full border-2 border-current" />
                )}
                Parent B
              </span>
            </div>
          </div>
        )}

        {/* Active/Approved Status */}
        {(agreement.status === 'approved' || agreement.status === 'active') &&
          agreement.effective_date && (
            <div className="mt-3 p-3 bg-cg-sage-subtle rounded-xl border-2 border-cg-sage-subtle">
              <p className="text-xs text-cg-sage-dark">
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
        <span className="text-xs text-muted-foreground font-medium">Click to view details</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-[var(--portal-primary)] group-hover:translate-x-1 transition-all duration-300" />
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
      <div className="w-20 h-20 mx-auto mb-6 rounded-2xl bg-gradient-to-br from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5 flex items-center justify-center shadow-md">
        <FileSignature className="h-10 w-10 text-[var(--portal-primary)]" />
      </div>
      <h3 className="text-xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
        No Agreements Yet
      </h3>
      <p className="text-muted-foreground font-medium mb-8 max-w-sm mx-auto leading-relaxed">
        Create your first SharedCare Agreement to establish clear guidelines for your co-parenting arrangement.
      </p>
      {canCreate && (
        <button
          onClick={onCreate}
          className="
            inline-flex items-center gap-2 px-6 py-3
            bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate text-white
            rounded-xl font-bold shadow-md hover:shadow-lg
            transition-all duration-300
          "
        >
          <Plus className="h-4 w-4" />
          Create First Agreement
        </button>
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
    schedule_swap: 'Schedule Swap',
    special_event: 'Special Event',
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
      onClick={onClick}
      className="
        w-full text-left bg-card border-2 border-border rounded-2xl p-5 shadow-lg
        hover:shadow-xl hover:border-cg-amber transition-all duration-300
        group
      "
    >
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cg-amber-subtle to-cg-amber-subtle flex items-center justify-center flex-shrink-0 shadow-md">
            <Handshake className="h-5 w-5 text-cg-amber-dark" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-foreground truncate group-hover:text-cg-amber-dark transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>
              {quickAccord.title}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5 font-medium">
              {quickAccord.accord_number}
            </p>
          </div>
        </div>
        <StatusBadge status={quickAccord.status} />
      </div>

      <div className="pl-[56px]">
        <div className="flex flex-wrap gap-2 mb-2">
          <span className={`px-2.5 py-0.5 text-xs font-semibold rounded-full border ${categoryColors[quickAccord.purpose_category] || categoryColors.other}`}>
            {categoryLabels[quickAccord.purpose_category] || 'Other'}
          </span>
          {quickAccord.event_date && (
            <span className="text-xs text-muted-foreground font-medium">
              {new Date(quickAccord.event_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
          )}
          {quickAccord.has_shared_expense && (
            <span className="px-2 py-0.5 bg-cg-sage-subtle text-cg-sage-dark text-xs font-semibold rounded-full border border-cg-sage-subtle">
              $ Expense
            </span>
          )}
        </div>
        {quickAccord.purpose_description && (
          <p className="text-sm text-muted-foreground font-medium line-clamp-2">{quickAccord.purpose_description}</p>
        )}
      </div>

      <div className="mt-4 pt-3 border-t-2 border-border flex items-center justify-between">
        <span className="text-xs text-muted-foreground font-medium">Click to view details</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-cg-amber-dark group-hover:translate-x-1 transition-all duration-300" />
      </div>
    </button>
  );
}

function BuilderChoiceModal({
  isOpen,
  isCreating,
  onClose,
  onSelectBuilder,
}: {
  isOpen: boolean;
  isCreating: boolean;
  onClose: () => void;
  onSelectBuilder: (agreementVersion: string, builder: 'aria' | 'wizard' | 'direct') => void;
}) {
  const [step, setStep] = useState<'type' | 'builder'>('type');
  const [selectedType, setSelectedType] = useState<string | null>(null);

  // Reset state when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      setStep('type');
      setSelectedType(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const tierCards = [
    {
      id: 'good_faith',
      title: 'Good Faith',
      icon: Handshake,
      description: 'A simple mutual agreement. Both parents acknowledge their commitment to co-parent cooperatively. No detailed sections to complete.',
      tag: 'Quick Start',
      tagClass: 'bg-cg-slate-subtle text-cg-slate-dark',
    },
    {
      id: 'co-operative',
      title: 'Co-Operative',
      icon: Users,
      description: '7 key sections covering parenting time, logistics, expenses, and communication. Automated events and obligations.',
      tag: 'Recommended',
      tagClass: 'bg-cg-sage/20 text-cg-sage',
      recommended: true,
    },
    {
      id: 'comprehensive',
      title: 'Comprehensive',
      icon: FileText,
      description: '18 detailed sections for high-conflict or court-ordered situations. Covers holidays, birthdays, vacations, school breaks, healthcare, and more.',
      tag: 'Most Detailed',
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
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
      <div className="bg-card rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto animate-in slide-in-from-bottom-4 duration-300 border-2 border-border">
        {/* Header */}
        <div className="p-6 border-b-2 border-border">
          <div className="flex items-center gap-3">
            {step === 'builder' && (
              <button aria-label="Back"
                onClick={() => { setStep('type'); setSelectedType(null); }}
                className="p-2 rounded-lg hover:bg-muted transition-colors"
              >
                <ArrowLeft className="h-5 w-5 text-muted-foreground" />
              </button>
            )}
            <div>
              <h2 className="text-2xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                {step === 'type' ? 'Choose Agreement Type' : 'Choose How to Build'}
              </h2>
              <p className="text-muted-foreground font-medium mt-1">
                {step === 'type'
                  ? 'Select the level of detail for your co-parenting agreement'
                  : `Building a ${selectedType === 'co-operative' ? 'Co-Operative' : 'Comprehensive'} agreement`
                }
              </p>
            </div>
          </div>
          {/* Step indicator */}
          <div className="flex items-center gap-2 mt-4">
            <div className={`h-1.5 flex-1 rounded-full ${step === 'type' ? 'bg-[var(--portal-primary)]' : 'bg-[var(--portal-primary)]/30'}`} />
            <div className={`h-1.5 flex-1 rounded-full ${step === 'builder' ? 'bg-[var(--portal-primary)]' : 'bg-border'}`} />
          </div>
        </div>

        {/* Step 1: Choose Agreement Type */}
        {step === 'type' && (
          <div className="p-6 space-y-4">
            {tierCards.map((tier) => {
              const Icon = tier.icon;
              return (
                <button
                  key={tier.id}
                  onClick={() => handleTypeSelect(tier.id)}
                  disabled={isCreating}
                  className={`
                    w-full text-left p-5 rounded-2xl transition-all duration-300
                    disabled:opacity-50 disabled:cursor-not-allowed group shadow-lg hover:shadow-xl
                    ${tier.recommended
                      ? 'border-2 border-cg-sage bg-cg-sage/5 hover:bg-cg-sage/10'
                      : 'border-2 border-border hover:border-[var(--portal-primary)]/50 hover:bg-[var(--portal-primary)]/5'
                    }
                  `}
                >
                  <div className="flex items-start gap-4">
                    <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-white flex-shrink-0 shadow-md group-hover:scale-105 transition-transform duration-300 ${
                      tier.recommended
                        ? 'bg-gradient-to-br from-cg-sage to-[#2D8A6A]'
                        : tier.id === 'good_faith'
                          ? 'bg-gradient-to-br from-cg-slate to-cg-slate'
                          : 'bg-gradient-to-br from-cg-slate to-cg-slate'
                    }`}>
                      <Icon className="h-7 w-7" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="font-bold text-foreground group-hover:text-[var(--portal-primary)] transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>
                          {tier.title}
                        </h3>
                        <span className={`px-2.5 py-0.5 text-xs font-bold rounded-full shadow-sm ${tier.tagClass}`}>
                          {tier.tag}
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground font-medium leading-relaxed">
                        {tier.description}
                      </p>
                    </div>
                    <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-[var(--portal-primary)] group-hover:translate-x-1 transition-all duration-300 flex-shrink-0 mt-4" />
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
              onClick={() => onSelectBuilder(selectedType!, 'aria')}
              disabled={isCreating}
              className="
                w-full text-left p-5 border-2 border-cg-amber-subtle rounded-2xl
                hover:border-cg-amber hover:bg-cg-amber-subtle
                transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed
                group shadow-lg hover:shadow-xl
              "
            >
              <div className="flex items-start gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cg-amber to-cg-amber-dark flex items-center justify-center text-white flex-shrink-0 shadow-md group-hover:scale-105 transition-transform duration-300">
                  <Sparkles className="h-7 w-7" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="font-bold text-foreground group-hover:text-cg-amber-dark transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>
                      Talk with ARIA
                    </h3>
                    <span className="px-2.5 py-0.5 bg-cg-amber-subtle text-cg-amber-dark text-xs font-bold rounded-full shadow-sm">
                      Recommended
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground font-medium leading-relaxed">
                    Describe your custody arrangement in your own words. ARIA will ask the right questions and build your agreement from the conversation.
                  </p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <span className="px-2.5 py-1 bg-cg-amber-subtle text-cg-amber-dark text-xs font-bold rounded-full">
                      Conversational
                    </span>
                    <span className="px-2.5 py-1 bg-cg-amber-subtle text-cg-amber-dark text-xs font-bold rounded-full">
                      Guided
                    </span>
                    <span className="px-2.5 py-1 bg-cg-amber-subtle text-cg-amber-dark text-xs font-bold rounded-full">
                      AI-Powered
                    </span>
                  </div>
                </div>
              </div>
            </button>

            {/* Fill Out a Form */}
            <button
              onClick={() => onSelectBuilder(selectedType!, 'wizard')}
              disabled={isCreating}
              className="
                w-full text-left p-5 border-2 border-border rounded-2xl
                hover:border-[var(--portal-primary)]/50 hover:bg-[var(--portal-primary)]/5
                transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed
                group shadow-lg hover:shadow-xl
              "
            >
              <div className="flex items-start gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[var(--portal-primary)] to-cg-slate flex items-center justify-center text-white flex-shrink-0 shadow-md group-hover:scale-105 transition-transform duration-300">
                  <FileText className="h-7 w-7" />
                </div>
                <div className="flex-1">
                  <h3 className="font-bold text-foreground group-hover:text-[var(--portal-primary)] transition-colors mb-1" style={{ fontFamily: 'var(--font-serif)' }}>
                    Fill Out a Form
                  </h3>
                  <p className="text-sm text-muted-foreground font-medium leading-relaxed">
                    {selectedType === 'co-operative'
                      ? 'Fill out a structured 7-section form covering custody, schedules, logistics, and more.'
                      : 'Fill out a detailed 18-section form covering all aspects of your parenting arrangement.'
                    }
                  </p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <span className="px-2.5 py-1 bg-[var(--portal-primary)]/10 text-[var(--portal-primary)] text-xs font-bold rounded-full">
                      Structured
                    </span>
                    <span className="px-2.5 py-1 bg-[var(--portal-primary)]/10 text-[var(--portal-primary)] text-xs font-bold rounded-full">
                      {selectedType === 'co-operative' ? '7 Sections' : '18 Sections'}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          </div>
        )}

        {/* Footer */}
        <div className="p-6 border-t-2 border-border bg-muted rounded-b-2xl">
          <button
            onClick={onClose}
            disabled={isCreating}
            className="
              w-full px-4 py-3 bg-card border-2 border-border
              text-foreground rounded-xl font-bold
              hover:bg-muted hover:border-border transition-all duration-300
              disabled:opacity-50 disabled:cursor-not-allowed
            "
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/* =============================================================================
   MAIN COMPONENT
   ============================================================================= */

function AgreementsListContent() {
  const { user } = useAuth();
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

  useEffect(() => {
    loadFamilyFiles();
  }, [urlFamilyFileId]);

  const loadFamilyFiles = async () => {
    try {
      setIsLoadingFamilyFiles(true);
      setError(null);
      const data = await familyFilesAPI.list();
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
    } catch (err: any) {
      console.error('Failed to load family files:', err);
      setError(err.message || 'Failed to load family files');
    } finally {
      setIsLoadingFamilyFiles(false);
    }
  };

  const handleSelectFamilyFile = async (familyFile: FamilyFileWithAgreements) => {
    setSelectedFamilyFile(familyFile);
    await Promise.all([
      loadAgreements(familyFile.id),
      loadQuickAccords(familyFile.id),
    ]);
  };

  const loadAgreements = async (familyFileId: string) => {
    try {
      setIsLoadingAgreements(true);
      setError(null);

      const data = await agreementsAPI.listForFamilyFile(familyFileId);
      setSelectedFamilyFile((prev) =>
        prev ? { ...prev, agreements: data.items as FamilyFileAgreement[] } : null
      );
    } catch (err: any) {
      console.error('Failed to load agreements:', err);
      if (err.status !== 404) {
        setError(err.message || 'Failed to load agreements');
      }
    } finally {
      setIsLoadingAgreements(false);
    }
  };

  const loadQuickAccords = async (familyFileId: string) => {
    try {
      setIsLoadingQuickAccords(true);
      const data = await quickAccordsAPI.list(familyFileId);
      setQuickAccords(data.items || []);
    } catch (err: any) {
      console.error('Failed to load quick accords:', err);
      setQuickAccords([]);
    } finally {
      setIsLoadingQuickAccords(false);
    }
  };

  const createAgreementWithBuilder = async (agreementVersion: string, builder: 'aria' | 'wizard' | 'direct') => {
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
    } catch (err: any) {
      console.error('Failed to create agreement:', err);
      setError(err.message || 'Failed to create agreement');
      setIsCreatingAgreement(false);
    }
  };

  const canCreateAgreement = selectedFamilyFile && !selectedFamilyFile.has_court_case;

  return (
    <div className="min-h-screen bg-background pb-20 lg:pb-0">
      <Navigation />

      {/* Page Header */}
      <header className="border-b-2 border-border bg-card/80 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.push('/dashboard')}
              className="p-2.5 rounded-xl bg-card border-2 border-border hover:border-[var(--portal-primary)]/30 hover:shadow-lg transition-all duration-300"
              aria-label="Go back"
            >
              <ChevronLeft className="h-5 w-5 text-muted-foreground" />
            </button>
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[var(--portal-primary)]/10 to-[var(--portal-primary)]/5 flex items-center justify-center shadow-md">
              <FileSignature className="h-6 w-6 text-[var(--portal-primary)]" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                Agreements
              </h1>
              <p className="text-sm text-muted-foreground font-medium">
                Living documents that guide your co-parenting
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex flex-col lg:flex-row gap-6">
          {/* Sidebar - Family File Selection */}
          <div className="w-full lg:w-80 lg:flex-shrink-0">
            <div className="bg-card rounded-2xl border-2 border-border shadow-lg p-5 sticky top-8">
              <h2 className="font-bold text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                <FolderOpen className="h-4 w-4 text-[var(--portal-primary)]" />
                Family Files
              </h2>

              {isLoadingFamilyFiles ? (
                <div className="flex items-center justify-center py-12">
                  <div className="w-10 h-10 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin" />
                </div>
              ) : familyFiles.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-sm text-muted-foreground font-medium mb-4">No family files</p>
                  <Link href="/family-files/new">
                    <button className="
                      inline-flex items-center gap-2 px-4 py-2 text-sm
                      bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate text-white
                      rounded-xl font-bold shadow-md hover:shadow-lg
                      transition-all duration-300
                    ">
                      <Plus className="h-4 w-4" />
                      Create Family File
                    </button>
                  </Link>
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
              <div className="bg-card rounded-2xl border-2 border-border shadow-lg">
                <div className="text-center py-16 px-6">
                  <div className="w-20 h-20 mx-auto mb-4 rounded-2xl bg-muted flex items-center justify-center shadow-md">
                    <FileText className="h-10 w-10 text-muted-foreground" />
                  </div>
                  <h3 className="text-lg font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                    Select a Family File
                  </h3>
                  <p className="text-muted-foreground font-medium">
                    Choose a family file from the sidebar to view and manage agreements
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Court Case Notice */}
                {selectedFamilyFile.has_court_case && (
                  <div className="bg-card rounded-2xl border-2 border-cg-amber-subtle shadow-lg p-5 bg-gradient-to-r from-cg-amber-subtle to-transparent">
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cg-amber to-cg-amber-dark flex items-center justify-center flex-shrink-0 shadow-md">
                        <Scale className="h-5 w-5 text-white" />
                      </div>
                      <div>
                        <h3 className="font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Court Custody Case Active</h3>
                        <p className="text-sm text-muted-foreground font-medium mt-1 leading-relaxed">
                          This family file has an active Court Custody Case. New SharedCare Agreements cannot be created. Use QuickAccords for situational agreements.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Family File Header */}
                <div className="bg-card rounded-2xl border-2 border-border shadow-lg p-5">
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-4">
                    <h2 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                      {selectedFamilyFile.title}
                    </h2>
                    {activeTab === 'agreements' ? (
                      <button
                        onClick={() => setShowBuilderChoice(true)}
                        disabled={isCreatingAgreement || !canCreateAgreement}
                        className={`
                          inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold
                          transition-all duration-300
                          ${!canCreateAgreement || isCreatingAgreement
                            ? 'bg-muted text-muted-foreground cursor-not-allowed'
                            : 'bg-gradient-to-r from-[var(--portal-primary)] to-cg-slate text-white shadow-md hover:shadow-lg'
                          }
                        `}
                      >
                        {isCreatingAgreement ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Creating...
                          </>
                        ) : !canCreateAgreement ? (
                          <>
                            <Lock className="h-4 w-4" />
                            Locked
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            Create Agreement
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        onClick={() => router.push(`/family-files/${selectedFamilyFile.id}/quick-accord/new`)}
                        className="
                          inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold
                          bg-gradient-to-r from-cg-amber to-cg-amber-dark text-white shadow-md hover:shadow-lg
                          transition-all duration-300
                        "
                      >
                        <Plus className="h-4 w-4" />
                        New QuickAccord
                      </button>
                    )}
                  </div>

                  {/* Tab Toggle */}
                  <div className="flex gap-1 p-1 bg-muted rounded-xl">
                    <button
                      onClick={() => setActiveTab('agreements')}
                      className={`
                        flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold transition-all duration-200
                        ${activeTab === 'agreements'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                        }
                      `}
                    >
                      <FileSignature className="h-4 w-4" />
                      SharedCare Agreements
                      {selectedFamilyFile.agreements && selectedFamilyFile.agreements.length > 0 && (
                        <span className="px-2 py-0.5 bg-[var(--portal-primary)]/10 text-[var(--portal-primary)] text-xs font-bold rounded-full">
                          {selectedFamilyFile.agreements.length}
                        </span>
                      )}
                    </button>
                    <button
                      onClick={() => setActiveTab('quickaccords')}
                      className={`
                        flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold transition-all duration-200
                        ${activeTab === 'quickaccords'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                        }
                      `}
                    >
                      <Handshake className="h-4 w-4" />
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
                      <div className="flex items-center justify-center py-16">
                        <div className="text-center">
                          <div className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" />
                          <p className="mt-4 text-muted-foreground font-medium">Loading agreements...</p>
                        </div>
                      </div>
                    )}

                    {/* Error State */}
                    {error && (
                      <div role="alert" className="bg-card rounded-2xl border-2 border-cg-error-subtle shadow-lg p-5 bg-gradient-to-r from-cg-error-subtle to-transparent">
                        <div className="flex items-start gap-3">
                          <div className="p-2 bg-gradient-to-br from-cg-error/10 to-cg-error/5 rounded-xl shadow-md">
                            <AlertCircle className="h-5 w-5 text-cg-error" />
                          </div>
                          <div className="flex-1">
                            <p className="font-bold text-cg-error-deep" style={{ fontFamily: 'var(--font-serif)' }}>Failed to load agreements</p>
                            <p className="text-sm text-cg-error-dark font-medium mt-1">{error}</p>
                            <button
                              onClick={() => loadAgreements(selectedFamilyFile.id)}
                              className="mt-3 px-4 py-2 bg-card border-2 border-[#FCA5A5] text-cg-error-dark rounded-xl text-sm font-bold hover:bg-cg-error-subtle transition-all duration-300"
                            >
                              Try Again
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Empty State */}
                    {!isLoadingAgreements &&
                      !error &&
                      (!selectedFamilyFile.agreements || selectedFamilyFile.agreements.length === 0) && (
                        <div className="space-y-4">
                          <div className="bg-card rounded-2xl border-2 border-border shadow-lg">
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
                      <div className="flex items-center justify-center py-16">
                        <div className="text-center">
                          <div className="w-14 h-14 border-3 border-cg-amber-subtle border-t-cg-amber rounded-full animate-spin mx-auto" />
                          <p className="mt-4 text-muted-foreground font-medium">Loading QuickAccords...</p>
                        </div>
                      </div>
                    )}

                    {!isLoadingQuickAccords && quickAccords.length === 0 && (
                      <div className="bg-card rounded-2xl border-2 border-border shadow-lg">
                        <div className="text-center py-16 px-6">
                          <div className="w-20 h-20 mx-auto mb-6 rounded-2xl bg-gradient-to-br from-cg-amber-subtle to-cg-amber-subtle flex items-center justify-center shadow-md">
                            <Handshake className="h-10 w-10 text-cg-amber" />
                          </div>
                          <h3 className="text-xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                            No QuickAccords Yet
                          </h3>
                          <p className="text-muted-foreground font-medium mb-8 max-w-sm mx-auto leading-relaxed">
                            QuickAccords are lightweight agreements for one-off arrangements like schedule swaps, special events, or travel plans.
                          </p>
                          <button
                            onClick={() => router.push(`/family-files/${selectedFamilyFile.id}/quick-accord/new`)}
                            className="
                              inline-flex items-center gap-2 px-6 py-3
                              bg-gradient-to-r from-cg-amber to-cg-amber-dark text-white
                              rounded-xl font-bold shadow-md hover:shadow-lg
                              transition-all duration-300
                            "
                          >
                            <Plus className="h-4 w-4" />
                            Create First QuickAccord
                          </button>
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
