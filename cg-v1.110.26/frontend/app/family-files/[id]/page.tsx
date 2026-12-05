'use client';

import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import {
  familyFilesAPI,
  quickAccordsAPI,
  agreementsAPI,
  getImageUrl,
  FamilyFileDetail,
  QuickAccord,
  Agreement,
  AgreementQuickSummary,
  ProfessionalAccess,
  ProfessionalAccessRequest,
} from '@/lib/api';
import { errorMessage } from '@/components/schedule-v2/format';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import {
  CGBadge,
  CGAvatar,
  CGEmptyState,
} from '@/components/cg';
import {
  ArrowLeft,
  FolderHeart,
  Users,
  Baby,
  FileText,
  Zap,
  Scale,
  Clock,
  CheckCircle,
  AlertCircle,
  Mail,
  Plus,
  Settings,
  MessageSquare,
  DollarSign,
  CalendarPlus,
  Send,
  Video,
  ChevronRight,
  ListChecks,
  Gift,
  Lock,
  Trash2,
  UserMinus,
  Pencil,
  Gavel,
  Briefcase,
  Building2,
  XCircle,
  CheckCircle2,
  ExternalLink,
  BookOpen,
  Plane,
  CalendarSync,
  PartyPopper,
  Moon,
  ClipboardList,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { IncomingCallBanner } from '@/components/kidcoms/incoming-call-banner';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { planUpgradeInfo } from '@/lib/plans';
import { TierBadge } from '@/components/tier-badge';
import { trackInviteCoParent } from '@/lib/analytics';

/* =============================================================================
   Family File Detail Page - "The Sanctuary of Truth"
   Clean, organized view of family file with quick actions
   ============================================================================= */

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  travel: Plane,
  schedule_swap: CalendarSync,
  special_event: PartyPopper,
  overnight: Moon,
  expense: DollarSign,
};

const isAuthError = (err: unknown) => {
  const msg = err instanceof Error ? err.message : '';
  return msg.includes('401') || msg.includes('Unauthorized');
};

/** Everything the page needs on load. Pure: no state, so it can run inside an effect. */
async function fetchFamilyFileData(id: string) {
  const [fileData, accordsData, agreementsData] = await Promise.all([
    familyFilesAPI.get(id),
    quickAccordsAPI.list(id),
    agreementsAPI.listForFamilyFile(id),
  ]);

  // Find active shared care agreement and fetch its summary
  // Prioritize 'active', then 'approved', then sorted by date (newest first)
  const sortedAgreements = (agreementsData.items || []).sort((a, b) =>
    new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  const active = sortedAgreements.find(a => a.status === 'active') ||
    sortedAgreements.find(a => a.status === 'approved') ||
    null;

  let summary: AgreementQuickSummary | null = null;
  if (active) {
    try {
      summary = await agreementsAPI.getQuickSummary(active.id);
    } catch (err) {
      // Don't fail the whole page load if summary fails
      console.error('Failed to load agreement summary:', err);
    }
  }

  return {
    fileData,
    accords: accordsData.items,
    agreements: agreementsData.items || [],
    active,
    summary,
  };
}

const quickActionClass =
  'flex items-start gap-4 p-4 rounded-xl border-2 border-border bg-card hover:bg-muted hover:border-cg-sage/30 transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage';

function QuickActionLink({
  href,
  icon: Icon,
  iconClass,
  title,
  description,
  badge,
}: {
  href: string;
  icon: LucideIcon;
  iconClass: string;
  title: string;
  description: string;
  badge?: React.ReactNode;
}) {
  return (
    <Link href={href} className={quickActionClass}>
      <Icon className={`h-5 w-5 mt-0.5 flex-shrink-0 ${iconClass}`} />
      <div>
        <div className="font-bold text-foreground flex items-center gap-1.5">
          {title}
          {badge}
        </div>
        <div className="text-sm text-muted-foreground font-medium">{description}</div>
      </div>
    </Link>
  );
}

const rowLinkClass =
  'w-full flex items-center justify-between gap-3 p-4 rounded-xl border-2 border-border bg-card hover:bg-muted hover:border-cg-sage/30 transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage';

const confirmRowClass = 'w-full flex items-center gap-3 p-3 min-h-11 rounded-xl border-2 transition-colors text-left';

function FamilyFileDetailContent() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  // Feature gates
  const kidcomsGate = useFeatureGate('kidspace', { familyFileId: id });
  const quickAccordsGate = useFeatureGate('quick_accords', { familyFileId: id });

  const [familyFile, setFamilyFile] = useState<FamilyFileDetail | null>(null);
  const [quickAccords, setQuickAccords] = useState<QuickAccord[]>([]);
  const [showAllAccords, setShowAllAccords] = useState(false);
  const [agreements, setAgreements] = useState<Agreement[]>([]);
  const [activeAgreement, setActiveAgreement] = useState<Agreement | null>(null);
  const [activeAgreementSummary, setActiveAgreementSummary] = useState<AgreementQuickSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Professional Access State
  const [professionals, setProfessionals] = useState<ProfessionalAccess[]>([]);
  const [pendingRequests, setPendingRequests] = useState<ProfessionalAccessRequest[]>([]);
  const [isInviteProfOpen, setIsInviteProfOpen] = useState(false);
  const [profEmail, setProfEmail] = useState('');
  const [isInvitingProf, setIsInvitingProf] = useState(false);
  const [profInviteError, setProfInviteError] = useState<string | null>(null);
  const [profInviteSuccess, setProfInviteSuccess] = useState<string | null>(null);
  const [isRevokingAccess, setIsRevokingAccess] = useState<string | null>(null);
  const [isProcessingRequest, setIsProcessingRequest] = useState<string | null>(null);
  const [profActionError, setProfActionError] = useState<string | null>(null);

  // Invitation State
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [isInviting, setIsInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);

  // Add child state
  const [isAddChildOpen, setIsAddChildOpen] = useState(false);
  const [childFirst, setChildFirst] = useState('');
  const [childLast, setChildLast] = useState('');
  const [childDob, setChildDob] = useState('');
  const [isAddingChild, setIsAddingChild] = useState(false);
  const [addChildError, setAddChildError] = useState<string | null>(null);

  // Settings State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [isSavingTitle, setIsSavingTitle] = useState(false);
  const [isRemovingParent, setIsRemovingParent] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const [showRemoveProfConfirm, setShowRemoveProfConfirm] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const applyData = (data: Awaited<ReturnType<typeof fetchFamilyFileData>>) => {
    setFamilyFile(data.fileData);
    setQuickAccords(data.accords);
    setAgreements(data.agreements);
    setActiveAgreement(data.active);
    setActiveAgreementSummary(data.summary);
  };

  const applyProfessionalAccess = (data: Awaited<ReturnType<typeof familyFilesAPI.getProfessionalAccess>>) => {
    setProfessionals(data.professionals || []);
    setPendingRequests(data.pending_requests || []);
  };

  const handleLoadError = (err: unknown) => {
    console.error('Failed to load family file:', err);
    if (isAuthError(err)) {
      router.push('/login');
      return;
    }
    setError(errorMessage(err, "We couldn't load this Family File. Check your connection and refresh the page."));
  };

  useEffect(() => {
    let alive = true;
    fetchFamilyFileData(id)
      .then((data) => {
        if (!alive) return;
        applyData(data);
        // Professional access is optional and loads after the main data.
        familyFilesAPI
          .getProfessionalAccess(id)
          .then((p) => alive && applyProfessionalAccess(p))
          .catch((err) => console.error('Failed to load professional access:', err));
      })
      .catch((err) => alive && handleLoadError(err))
      .finally(() => alive && setIsLoading(false));
    return () => {
      alive = false;
    };
    // Handlers only call state setters and router; re-run only when the id changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /** Reload after a change (called from event handlers). */
  const loadData = async () => {
    try {
      applyData(await fetchFamilyFileData(id));
      loadProfessionalAccess();
    } catch (err: unknown) {
      handleLoadError(err);
    }
  };

  const loadProfessionalAccess = async () => {
    try {
      applyProfessionalAccess(await familyFilesAPI.getProfessionalAccess(id));
    } catch (err) {
      // Silently fail - professional access is optional
      console.error('Failed to load professional access:', err);
    }
  };

  const handleInvite = async () => {
    if (!inviteEmail) {
      setInviteError("Enter the other parent's email address.");
      return;
    }

    try {
      setIsInviting(true);
      setInviteError(null);
      setInviteSuccess(null);
      await familyFilesAPI.inviteParentB(id, inviteEmail);
      trackInviteCoParent();
      setInviteSuccess(`Invitation sent to ${inviteEmail}.`);
      setInviteEmail('');
      await loadData();
      setTimeout(() => {
        setIsInviteOpen(false);
        setInviteSuccess(null);
      }, 2000);
    } catch (err: unknown) {
      console.error('Failed to invite parent:', err);
      setInviteError(errorMessage(err, "We couldn't send the invitation. Check the email address and try again."));
    } finally {
      setIsInviting(false);
    }
  };

  const handleAddChild = async () => {
    if (!childFirst.trim() || !childLast.trim() || !childDob) {
      setAddChildError("Enter the child's first name, last name and date of birth.");
      return;
    }
    try {
      setIsAddingChild(true);
      setAddChildError(null);
      await familyFilesAPI.addChild(id, {
        first_name: childFirst.trim(),
        last_name: childLast.trim(),
        date_of_birth: childDob,
      });
      setIsAddChildOpen(false);
      setChildFirst('');
      setChildLast('');
      setChildDob('');
      await loadData();
    } catch (err: unknown) {
      console.error('Failed to add child:', err);
      setAddChildError(errorMessage(err, "We couldn't add this child. Try again in a moment."));
    } finally {
      setIsAddingChild(false);
    }
  };

  const handleSaveTitle = async () => {
    if (!newTitle.trim()) return;

    try {
      setIsSavingTitle(true);
      setSettingsError(null);
      await familyFilesAPI.update(id, { title: newTitle.trim() });
      await loadData();
      setIsEditingTitle(false);
    } catch (err: unknown) {
      console.error('Failed to update title:', err);
      setSettingsError(errorMessage(err, "We couldn't save the new name. Try again in a moment."));
    } finally {
      setIsSavingTitle(false);
    }
  };

  const handleRemoveParentB = async () => {
    try {
      setIsRemovingParent(true);
      setSettingsError(null);
      await familyFilesAPI.removeParentB(id);
      await loadData();
      setShowRemoveConfirm(false);
    } catch (err: unknown) {
      console.error('Failed to remove other parent:', err);
      setSettingsError(errorMessage(err, "We couldn't remove the other parent. Try again in a moment."));
    } finally {
      setIsRemovingParent(false);
    }
  };

  const handleDelete = async () => {
    try {
      setIsDeleting(true);
      setSettingsError(null);
      await familyFilesAPI.delete(id);
      router.push('/family-files');
    } catch (err: unknown) {
      console.error('Failed to delete family file:', err);
      setSettingsError(errorMessage(err, "We couldn't delete this Family File. Try again in a moment."));
      setIsDeleting(false);
    }
  };

  const handleOpenSettings = () => {
    setNewTitle(familyFile?.title || '');
    setSettingsError(null);
    setShowDeleteConfirm(false);
    setShowRemoveConfirm(false);
    setIsEditingTitle(false);
    setIsSettingsOpen(true);
  };

  // Professional Access Handlers
  const handleInviteProfessional = async () => {
    if (!profEmail) {
      setProfInviteError("Enter the professional's email address.");
      return;
    }

    try {
      setIsInvitingProf(true);
      setProfInviteError(null);
      setProfInviteSuccess(null);
      await familyFilesAPI.inviteProfessional(id, { email: profEmail });
      setProfInviteSuccess(`Invitation sent to ${profEmail}.`);
      setProfEmail('');
      loadProfessionalAccess();
      setTimeout(() => {
        setIsInviteProfOpen(false);
        setProfInviteSuccess(null);
      }, 2000);
    } catch (err: unknown) {
      console.error('Failed to invite professional:', err);
      const upgrade = planUpgradeInfo(err);
      setProfInviteError(
        upgrade
          ? `${upgrade.message} Go to Settings, then Billing, to upgrade to ${upgrade.requiredPlanName}.`
          : errorMessage(err, "We couldn't send the invitation. Check the email address and try again."),
      );
    } finally {
      setIsInvitingProf(false);
    }
  };

  const handleApproveRequest = async (requestId: string) => {
    try {
      setIsProcessingRequest(requestId);
      setProfActionError(null);
      await familyFilesAPI.approveProfessionalRequest(id, requestId);
      loadProfessionalAccess();
    } catch (err: unknown) {
      console.error('Failed to approve request:', err);
      setProfActionError(errorMessage(err, "We couldn't approve this request. Try again in a moment."));
    } finally {
      setIsProcessingRequest(null);
    }
  };

  const handleDeclineRequest = async (requestId: string) => {
    try {
      setIsProcessingRequest(requestId);
      setProfActionError(null);
      await familyFilesAPI.declineProfessionalRequest(id, requestId);
      loadProfessionalAccess();
    } catch (err: unknown) {
      console.error('Failed to decline request:', err);
      setProfActionError(errorMessage(err, "We couldn't decline this request. Try again in a moment."));
    } finally {
      setIsProcessingRequest(null);
    }
  };

  const handleRevokeProfessionalAccess = async (assignmentId: string) => {
    try {
      setIsRevokingAccess(assignmentId);
      setProfActionError(null);
      await familyFilesAPI.revokeProfessionalAccess(id, assignmentId);
      loadProfessionalAccess();
    } catch (err: unknown) {
      console.error('Failed to revoke access:', err);
      setProfActionError(errorMessage(err, "We couldn't remove this professional's access. Try again in a moment."));
    } finally {
      setIsRevokingAccess(null);
    }
  };

  const getProfessionalTypeLabel = (type: string) => {
    const labels: Record<string, string> = {
      attorney: 'Attorney',
      paralegal: 'Paralegal',
      mediator: 'Mediator',
      parenting_coordinator: 'Parenting coordinator',
      intake_coordinator: 'Intake coordinator',
      practice_admin: 'Practice admin',
    };
    return labels[type] || type;
  };

  const getRoleName = (role: string | null) => {
    if (!role) return 'Parent';
    switch (role) {
      case 'mother': return 'Mother';
      case 'father': return 'Father';
      case 'parent_a': return 'Parent A';
      case 'parent_b': return 'Parent B';
      default: return role;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'active':
        return <CGBadge variant="sage">Active</CGBadge>;
      case 'pending_approval':
        return <CGBadge variant="amber">Pending</CGBadge>;
      case 'completed':
        return <CGBadge variant="slate">Completed</CGBadge>;
      case 'draft':
        return <CGBadge variant="default">Draft</CGBadge>;
      case 'revoked':
        return <CGBadge variant="amber">Revoked</CGBadge>;
      default:
        return <CGBadge variant="default">{status}</CGBadge>;
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20" role="status">
        <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin" aria-hidden="true" />
        <p className="mt-4 text-muted-foreground font-medium">Loading your Family File…</p>
      </div>
    );
  }

  if (error || !familyFile) {
    return (
      <div className="space-y-4">
        <Link
          href="/family-files"
          className="inline-flex items-center gap-2 min-h-11 text-muted-foreground hover:text-foreground font-medium transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Family Files
        </Link>
        <div role="alert" className="bg-card border-2 border-cg-error-subtle rounded-2xl p-6">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" />
            <p className="text-cg-error font-bold">
              {error || "We couldn't find this Family File. Go back to your Family Files to see the ones you can open."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const isParentA = familyFile.parent_a_id === user?.id;
  const visibleAccords = showAllAccords ? quickAccords : quickAccords.slice(0, 3);

  return (
    <div className="space-y-6">
      {/* Incoming Call Banner */}
      <IncomingCallBanner familyFileId={id} />

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-4 min-w-0">
          <Button asChild variant="ghost" size="icon" className="flex-shrink-0">
            <Link href="/family-files" aria-label="Back to Family Files">
              <ArrowLeft className="h-5 w-5" />
            </Link>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <FolderHeart className="h-5 w-5 text-cg-sage" />
              <h1 className="text-2xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>{familyFile.title}</h1>
              {familyFile.has_court_case && (
                <CGBadge variant="slate">
                  <Scale className="h-3 w-3 mr-1" />
                  Court linked
                </CGBadge>
              )}
            </div>
            <p className="text-muted-foreground mt-1 ml-8">{familyFile.family_file_number}</p>
          </div>
        </div>
        <Sheet open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" onClick={handleOpenSettings} className="flex-shrink-0">
              <Settings className="h-4 w-4" />
              Settings
            </Button>
          </SheetTrigger>
          <SheetContent className="w-full sm:max-w-md overflow-y-auto">
            <SheetHeader>
              <SheetTitle className="flex items-center gap-3" style={{ fontFamily: 'var(--font-serif)' }}>
                <Settings className="h-5 w-5 text-cg-sage" />
                Family File settings
              </SheetTitle>
              <SheetDescription className="text-muted-foreground font-medium">
                Rename this Family File, send it to court, or manage who has access
              </SheetDescription>
            </SheetHeader>

            <div className="py-6 space-y-6">
              {/* Error Display */}
              {settingsError && (
                <Alert variant="destructive" role="alert">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{settingsError}</AlertDescription>
                </Alert>
              )}

              {/* Edit Title Section */}
              <div className="space-y-3">
                <Label htmlFor="family-file-name" className="text-sm font-medium text-foreground">Family File name</Label>
                {isEditingTitle ? (
                  <div className="space-y-3">
                    <Input
                      id="family-file-name"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Enter a name"
                      className="focus-visible:ring-cg-sage border-2"
                    />
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        onClick={handleSaveTitle}
                        disabled={isSavingTitle || !newTitle.trim()}
                      >
                        {isSavingTitle ? 'Saving name…' : 'Save name'}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setIsEditingTitle(false);
                          setNewTitle(familyFile?.title || '');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-muted border-2 border-border">
                    <span id="family-file-name" className="text-foreground font-medium">{familyFile?.title}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Rename Family File"
                      onClick={() => setIsEditingTitle(true)}
                    >
                      <Pencil className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                )}
              </div>

              {/* Divider */}
              <div className="border-t border-border" />

              {/* Send to Court Section */}
              <div className="space-y-3">
                <h3 className="text-sm font-medium text-foreground">Court filing</h3>
                <p className="text-sm text-muted-foreground font-medium">
                  Start the FL-300/FL-311 process to submit your Family File to the court.
                </p>
                <Link
                  href={`/family-files/${id}/court-filing`}
                  className={`${confirmRowClass} border-cg-slate-subtle bg-cg-slate-subtle hover:border-cg-slate-light`}
                >
                  <Gavel className="h-5 w-5 text-cg-slate flex-shrink-0" />
                  <span className="font-bold text-foreground">Send Family File to court</span>
                </Link>
              </div>

              {/* Remove or delete - Only for Parent A */}
              {isParentA && (
                <>
                  <div className="border-t border-border" />

                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-medium text-cg-error">Remove or delete</h3>
                      <p className="text-sm text-muted-foreground font-medium mt-1">
                        These actions can&apos;t be undone.
                      </p>
                    </div>

                    {/* Remove Parent B */}
                    {(familyFile?.parent_b_id || familyFile?.parent_b_email) && !familyFile?.has_court_case && (
                      <div className="space-y-2">
                        {!showRemoveConfirm ? (
                          <button
                            type="button"
                            onClick={() => setShowRemoveConfirm(true)}
                            className={`${confirmRowClass} border-cg-amber-subtle bg-cg-amber-subtle hover:border-cg-amber`}
                          >
                            <UserMinus className="h-5 w-5 text-cg-amber-dark flex-shrink-0" />
                            <div>
                              <div className="font-bold text-foreground">Remove the other parent</div>
                              <div className="text-sm text-muted-foreground font-medium">
                                End their access to this Family File
                              </div>
                            </div>
                          </button>
                        ) : (
                          <div className="p-4 rounded-xl border-2 border-cg-amber bg-cg-amber-subtle space-y-3">
                            <p className="text-sm text-foreground font-bold">
                              Remove the other parent from this Family File?
                            </p>
                            <p className="text-sm text-muted-foreground font-medium">
                              They will lose access to this Family File and all shared data.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="warning"
                                onClick={handleRemoveParentB}
                                disabled={isRemovingParent}
                              >
                                {isRemovingParent ? 'Removing…' : 'Remove the other parent'}
                              </Button>
                              <Button type="button" variant="outline" onClick={() => setShowRemoveConfirm(false)}>
                                Keep access
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Remove Legal Professional */}
                    {professionals.length > 0 && (
                      <div className="space-y-2">
                        {!showRemoveProfConfirm ? (
                          <button
                            type="button"
                            onClick={() => setShowRemoveProfConfirm(true)}
                            className={`${confirmRowClass} border-cg-amber-subtle bg-cg-amber-subtle hover:border-cg-amber`}
                          >
                            <Briefcase className="h-5 w-5 text-cg-amber-dark flex-shrink-0" />
                            <div>
                              <div className="font-bold text-foreground">Remove legal professional</div>
                              <div className="text-sm text-muted-foreground font-medium">
                                End access for {professionals[0]?.firm_name || professionals[0]?.professional_name || 'your legal professional'}
                              </div>
                            </div>
                          </button>
                        ) : (
                          <div className="p-4 rounded-xl border-2 border-cg-amber bg-cg-amber-subtle space-y-3">
                            <p className="text-sm text-foreground font-bold">
                              Remove legal professional access?
                            </p>
                            <p className="text-sm text-muted-foreground font-medium">
                              {professionals[0]?.firm_name || professionals[0]?.professional_name} will lose access to this Family File.
                              You can invite a new firm from the professional directory afterwards.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="warning"
                                onClick={() => {
                                  if (professionals[0]?.assignment_id) {
                                    handleRevokeProfessionalAccess(professionals[0].assignment_id);
                                  }
                                  setShowRemoveProfConfirm(false);
                                }}
                                disabled={isRevokingAccess !== null}
                              >
                                {isRevokingAccess ? 'Removing…' : 'Remove professional'}
                              </Button>
                              <Button type="button" variant="outline" onClick={() => setShowRemoveProfConfirm(false)}>
                                Keep access
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Delete Family File */}
                    {!familyFile?.has_court_case && (
                      <div className="space-y-2">
                        {!showDeleteConfirm ? (
                          <button
                            type="button"
                            onClick={() => setShowDeleteConfirm(true)}
                            className={`${confirmRowClass} border-cg-error-subtle bg-cg-error-subtle hover:border-cg-error/40`}
                          >
                            <Trash2 className="h-5 w-5 text-cg-error flex-shrink-0" />
                            <div>
                              <div className="font-bold text-cg-error">Delete Family File</div>
                              <div className="text-sm text-muted-foreground font-medium">
                                Permanently delete this Family File and all its data
                              </div>
                            </div>
                          </button>
                        ) : (
                          <div className="p-4 rounded-xl border-2 border-cg-error/40 bg-cg-error-subtle space-y-3">
                            <p className="text-sm text-foreground font-bold">
                              Delete this Family File?
                            </p>
                            <p className="text-sm text-muted-foreground font-medium">
                              This permanently deletes the Family File, all agreements, messages, and related data. You can&apos;t undo this.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="destructive"
                                onClick={handleDelete}
                                disabled={isDeleting}
                              >
                                {isDeleting ? 'Deleting…' : 'Delete Family File and all data'}
                              </Button>
                              <Button type="button" variant="outline" onClick={() => setShowDeleteConfirm(false)}>
                                Keep Family File
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Court Case Warning */}
                    {familyFile?.has_court_case && (
                      <div className="p-4 rounded-xl bg-muted border-2 border-border flex items-center gap-3">
                        <Scale className="h-5 w-5 text-cg-slate flex-shrink-0" />
                        <p className="text-sm text-muted-foreground font-medium">
                          Removal and deletion are turned off because this Family File is linked to a court case.
                        </p>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>

      {/* Status Alert */}
      {!familyFile.is_complete && (
        <div className="bg-card border-2 border-cg-amber/30 rounded-2xl p-6">
          <div className="flex items-center gap-3">
            <Clock className="h-5 w-5 text-cg-amber flex-shrink-0" />
            <p className="text-foreground font-medium">
              {familyFile.parent_b_email ? (
                <>Waiting for <span className="font-bold">{familyFile.parent_b_email}</span> to accept the invitation.</>
              ) : (
                <>Invite the other parent to finish setting up this Family File.</>
              )}
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left Column - Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Quick Actions */}
          <section className="bg-card border-2 border-border rounded-2xl p-6" aria-labelledby="quick-actions-heading">
            <div className="mb-6">
              <h2 id="quick-actions-heading" className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Quick actions</h2>
            </div>
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <QuickActionLink
                  href={`/payments/new?familyFileId=${id}`}
                  icon={DollarSign}
                  iconClass="text-cg-sage-dark"
                  title="ClearFund request"
                  description="Ask the other parent to share an expense"
                />
                <QuickActionLink
                  href={`/family-files/${id}/child-support`}
                  icon={Scale}
                  iconClass="text-cg-amber-dark"
                  title="Child support"
                  badge={<span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-cg-amber-subtle text-cg-amber-dark">SDU</span>}
                  description="Log state disbursement payments"
                />
                <QuickActionLink
                  href={`/schedule?familyFileId=${id}&action=new-event`}
                  icon={CalendarPlus}
                  iconClass="text-cg-slate"
                  title="New event"
                  description="Add to the shared calendar"
                />
                <QuickActionLink
                  href={`/messages?familyFileId=${id}`}
                  icon={MessageSquare}
                  iconClass="text-cg-sage"
                  title="Messages"
                  description="Message the other parent"
                />

                {kidcomsGate.hasAccess ? (
                  <QuickActionLink
                    href={`/family-files/${id}/kidcoms`}
                    icon={Video}
                    iconClass="text-cg-slate"
                    title="KidSpace"
                    description="Video calls for kids"
                  />
                ) : (
                  <Link href="/settings/billing" className={`${quickActionClass} bg-muted`}>
                    <Video className="h-5 w-5 mt-0.5 flex-shrink-0 text-muted-foreground" />
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-muted-foreground">KidSpace</span>
                        <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Locked" />
                        <TierBadge tier="plus" size="sm" />
                      </div>
                      <div className="text-sm text-muted-foreground font-medium">
                        Chat, calls, and games with your kids. Part of Plus.
                      </div>
                    </div>
                  </Link>
                )}

                <QuickActionLink
                  href={`/family-files/${id}/chores`}
                  icon={ListChecks}
                  iconClass="text-cg-slate"
                  title="Chores"
                  description="Assign tasks, approve completions"
                />
                <QuickActionLink
                  href={`/family-files/${id}/rewards`}
                  icon={Gift}
                  iconClass="text-cg-amber-dark"
                  title="Rewards"
                  description="Set up rewards, deliver redemptions"
                />

                {!familyFile.parent_b_id && (
                  <Dialog open={isInviteOpen} onOpenChange={setIsInviteOpen}>
                    <DialogTrigger asChild>
                      <button
                        type="button"
                        className="flex items-start gap-4 p-4 rounded-xl border-2 border-cg-sage/30 bg-cg-sage-subtle hover:border-cg-sage/50 transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                      >
                        <Mail className="h-5 w-5 mt-0.5 flex-shrink-0 text-cg-sage" />
                        <div>
                          <div className="font-bold text-foreground">Invite the other parent</div>
                          <div className="text-sm text-muted-foreground font-medium">
                            Send an invitation email
                          </div>
                        </div>
                      </button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-md">
                      <DialogHeader>
                        <DialogTitle>Invite the other parent</DialogTitle>
                        <DialogDescription>
                          We&apos;ll email the other parent an invitation to join this Family File.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div className="space-y-2">
                          <Label htmlFor="email">Email address</Label>
                          <Input autoComplete="email"
                            id="email"
                            placeholder="name@example.com"
                            type="email"
                            value={inviteEmail}
                            onChange={(e) => setInviteEmail(e.target.value)}
                            className="focus-visible:ring-cg-sage"
                          />
                        </div>
                        {inviteError && (
                          <Alert variant="destructive" role="alert">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{inviteError}</AlertDescription>
                          </Alert>
                        )}
                        {inviteSuccess && (
                          <Alert className="bg-cg-sage-subtle text-cg-sage-dark border-cg-sage/30" role="status">
                            <CheckCircle className="h-4 w-4 text-cg-sage" />
                            <AlertDescription>{inviteSuccess}</AlertDescription>
                          </Alert>
                        )}
                      </div>
                      <DialogFooter className="gap-2">
                        <Button type="button" variant="ghost" onClick={() => setIsInviteOpen(false)}>
                          Cancel
                        </Button>
                        <Button type="button" onClick={handleInvite} disabled={isInviting || !!inviteSuccess}>
                          {isInviting ? (
                            <>
                              <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" aria-hidden="true" />
                              Sending invitation…
                            </>
                          ) : (
                            <>
                              <Send className="h-4 w-4" />
                              Send invitation
                            </>
                          )}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                )}
              </div>
            </div>
          </section>

          {/* QuickAccords */}
          <section className="bg-card border-2 border-border rounded-2xl p-6" aria-labelledby="quick-accords-heading">
            <div className="flex items-center justify-between gap-3 mb-6">
              <div className="flex items-center gap-3">
                <Zap className="h-5 w-5 text-cg-amber" />
                <div>
                  <h2 id="quick-accords-heading" className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>QuickAccords</h2>
                  <p className="text-sm text-muted-foreground font-medium">One-time agreements for trips, swaps and events</p>
                </div>
              </div>
              {quickAccordsGate.hasAccess ? (
                <Button asChild>
                  <Link href={`/family-files/${id}/quick-accord/new`}>
                    <Plus className="h-4 w-4" />
                    New QuickAccord
                  </Link>
                </Button>
              ) : (
                <Button asChild variant="outline">
                  <Link href="/settings/billing">
                    <Lock className="h-4 w-4" />
                    New QuickAccord
                    <TierBadge tier="plus" size="sm" />
                  </Link>
                </Button>
              )}
            </div>
            <div>
              {quickAccords.length === 0 ? (
                <CGEmptyState
                  icon={<Zap className="h-6 w-6" />}
                  title="No QuickAccords yet"
                  description="QuickAccords you and the other parent agree on show up here. Create one for a schedule swap, a trip or an event."
                  size="sm"
                />
              ) : (
                <div className="space-y-3">
                  {visibleAccords.map((accord) => {
                    const AccordIcon = CATEGORY_ICONS[accord.purpose_category] || ClipboardList;
                    return (
                      <Link
                        key={accord.id}
                        href={`/family-files/${id}/quick-accord/${accord.id}`}
                        className={rowLinkClass}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <AccordIcon className="h-5 w-5 text-cg-sage flex-shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium text-foreground truncate">{accord.title}</div>
                            <div className="text-sm text-muted-foreground">
                              {accord.accord_number}
                              {accord.event_date && ` - ${new Date(accord.event_date).toLocaleDateString()}`}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {getStatusBadge(accord.status)}
                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        </div>
                      </Link>
                    );
                  })}
                  {quickAccords.length > 3 && (
                    <button
                      type="button"
                      className="w-full min-h-11 text-muted-foreground hover:text-foreground font-medium py-2 transition-colors"
                      onClick={() => setShowAllAccords((v) => !v)}
                      aria-expanded={showAllAccords}
                    >
                      {showAllAccords ? 'Show fewer QuickAccords' : `Show all QuickAccords (${quickAccords.length})`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* SharedCare Agreements */}
          <section className="bg-card border-2 border-border rounded-2xl p-6" aria-labelledby="agreements-heading">
            <div className="flex items-center justify-between gap-3 mb-6">
              <div className="flex items-center gap-3">
                <FileText className="h-5 w-5 text-muted-foreground" />
                <div>
                  <h2 id="agreements-heading" className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>SharedCare agreements</h2>
                  <p className="text-sm text-muted-foreground font-medium">Full parenting agreements</p>
                </div>
              </div>
              {familyFile.can_create_shared_care_agreement && (
                <Button asChild variant="outline">
                  <Link href={`/agreements/new?familyFileId=${id}`}>
                    <Plus className="h-4 w-4" />
                    New agreement
                  </Link>
                </Button>
              )}
            </div>
            <div>
              {agreements.length === 0 ? (
                <CGEmptyState
                  icon={<FileText className="h-6 w-6" />}
                  title="No SharedCare agreements yet"
                  description={
                    familyFile.can_create_shared_care_agreement
                      ? 'Your parenting agreements show up here. Start one to set out the schedule, holidays and decisions.'
                      : 'New agreements need court approval while a court case is linked.'
                  }
                  size="sm"
                />
              ) : (
                <div className="space-y-3">
                  {agreements.slice(0, 3).map((agreement) => (
                    <Link
                      key={agreement.id}
                      href={`/agreements/${agreement.id}`}
                      className={rowLinkClass}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FileText className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                        <div className="min-w-0">
                          <div className="font-medium text-foreground truncate">{agreement.title}</div>
                          <div className="text-sm text-muted-foreground">
                            {new Date(agreement.created_at).toLocaleDateString()}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {getStatusBadge(agreement.status)}
                        <ChevronRight className="h-4 w-4 text-muted-foreground" />
                      </div>
                    </Link>
                  ))}
                  <Link
                    href={`/agreements?familyFileId=${id}`}
                    className="flex w-full min-h-11 items-center justify-center text-muted-foreground hover:text-foreground font-medium py-2 transition-colors"
                  >
                    See all agreements ({agreements.length})
                  </Link>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right Column - Sidebar */}
        <div className="space-y-6">
          {/* Parents */}
          <section className="bg-card border-2 border-border rounded-2xl p-6" aria-labelledby="parents-heading">
            <div className="flex items-center gap-3 mb-6">
              <Users className="h-5 w-5 text-cg-sage" />
              <h2 id="parents-heading" className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Parents</h2>
            </div>
            <div className="space-y-4">
              {/* Parent A */}
              <div className="flex items-center gap-3">
                <CGAvatar name={getRoleName(familyFile.parent_a_role)} size="md" color="sage" />
                <div className="flex-1">
                  <div className="font-medium text-foreground">{getRoleName(familyFile.parent_a_role)}</div>
                  <div className="text-sm text-muted-foreground">
                    {isParentA ? 'You' : 'The other parent'}
                  </div>
                </div>
                {isParentA && <CGBadge variant="sage">You</CGBadge>}
              </div>

              {/* Parent B */}
              <div className="flex items-center gap-3">
                {familyFile.parent_b_id ? (
                  <CGAvatar name={getRoleName(familyFile.parent_b_role)} size="md" color="slate" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                    <Mail className="h-4 w-4 text-muted-foreground" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-foreground">
                    {familyFile.parent_b_id
                      ? getRoleName(familyFile.parent_b_role)
                      : 'Invitation pending'}
                  </div>
                  <div className="text-sm text-muted-foreground truncate">
                    {familyFile.parent_b_email || 'Not invited yet'}
                  </div>
                </div>
                {familyFile.parent_b_id && !isParentA && (
                  <CGBadge variant="slate">You</CGBadge>
                )}
              </div>
            </div>
          </section>

          {/* Children */}
          <section className="bg-card border-2 border-border rounded-2xl p-6" aria-labelledby="children-heading">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <Baby className="h-5 w-5 text-cg-sage" />
                <h2 id="children-heading" className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Children</h2>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Add a child"
                onClick={() => {
                  setAddChildError(null);
                  setIsAddChildOpen(true);
                }}
              >
                <Plus className="h-4 w-4 text-muted-foreground" />
              </Button>
            </div>
            <div>
              {familyFile.children.length === 0 ? (
                <CGEmptyState
                  icon={<Baby className="h-6 w-6" />}
                  title="No children added"
                  description="Children you add show up here. Both parents approve each profile."
                  action={{
                    label: 'Add a child',
                    onClick: () => {
                      setAddChildError(null);
                      setIsAddChildOpen(true);
                    },
                  }}
                  size="sm"
                />
              ) : (
                <ul className="space-y-2">
                  {familyFile.children.map((child) => {
                    const childDisplayName = child.preferred_name || child.first_name;
                    return (
                      <li
                        key={child.id}
                        className="flex items-center gap-2 p-2 rounded-xl hover:bg-muted/50 transition-colors"
                      >
                        <Link
                          href={`/family-files/${id}/children/${child.id}`}
                          className="flex items-center gap-3 flex-1 min-w-0 min-h-11 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                        >
                          <CGAvatar
                            name={childDisplayName}
                            src={child.photo_url ? getImageUrl(child.photo_url) ?? undefined : undefined}
                            size="sm"
                            color="sage"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-foreground truncate">
                              {childDisplayName} {child.last_name}
                            </div>
                            <div className="text-sm text-muted-foreground">
                              {new Date(child.date_of_birth).toLocaleDateString()}
                            </div>
                          </div>
                          {child.status !== 'active' && (
                            <CGBadge variant="default" className="flex-shrink-0">
                              {child.status}
                            </CGBadge>
                          )}
                        </Link>
                        <Link
                          href={`/messages/child/${child.id}`}
                          className="flex items-center justify-center gap-1.5 flex-shrink-0 min-h-11 min-w-11 px-3 rounded-xl bg-cg-sage-subtle text-cg-sage-dark hover:bg-cg-sage/20 transition-colors text-sm font-semibold"
                          aria-label={`Message ${childDisplayName}`}
                          title={`Message ${childDisplayName}`}
                        >
                          <MessageSquare className="h-4 w-4" />
                          <span className="hidden sm:inline" aria-hidden="true">Message</span>
                        </Link>
                        <Link
                          href={`/family-files/${familyFile.id}/library?childId=${child.id}`}
                          className="flex items-center justify-center gap-1.5 flex-shrink-0 min-h-11 min-w-11 px-3 rounded-xl bg-cg-amber-subtle text-cg-amber-dark hover:bg-cg-amber/20 transition-colors text-sm font-semibold"
                          aria-label={`Read together with ${childDisplayName}`}
                          title={`Read a book together with ${childDisplayName} on a video call`}
                        >
                          <BookOpen className="h-4 w-4" />
                          <span className="hidden sm:inline" aria-hidden="true">Read together</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* Info */}
          <section className="bg-card border-2 border-border rounded-2xl p-6" aria-labelledby="details-heading">
            <h2 id="details-heading" className="text-xl font-bold text-foreground mb-6" style={{ fontFamily: 'var(--font-serif)' }}>Details</h2>

            {/* Quick Facts from Active Agreement */}
            {activeAgreementSummary && activeAgreementSummary.key_points && activeAgreementSummary.key_points.length > 0 && (
              <div className="mb-6 pb-6 border-b border-border">
                <h3 className="text-sm font-bold text-foreground mb-3">Quick facts</h3>
                <div className="space-y-2">
                  {activeAgreementSummary.key_points.map((point, idx) => (
                    <div key={idx} className="flex gap-2 text-sm text-muted-foreground">
                      <div className="prose prose-sm max-w-none prose-p:my-0 prose-strong:text-foreground prose-strong:font-semibold">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{point}</ReactMarkdown>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <dl className="space-y-3 text-sm">
              {familyFile.state && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Location</dt>
                  <dd className="text-foreground font-medium text-right">
                    {familyFile.county && `${familyFile.county}, `}{familyFile.state}
                  </dd>
                </div>
              )}

              {activeAgreement && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Active agreement</dt>
                  <dd className="text-foreground font-medium">
                    {new Date(activeAgreement.effective_date || activeAgreement.created_at).toLocaleDateString()}
                  </dd>
                </div>
              )}

              <div className="flex justify-between items-center gap-3">
                <dt className="text-muted-foreground">ARIA</dt>
                <dd>
                  <CGBadge variant={familyFile.aria_enabled ? 'sage' : 'default'}>
                    {familyFile.aria_enabled ? 'On' : 'Off'}
                  </CGBadge>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Created</dt>
                <dd className="text-foreground font-medium">
                  {new Date(familyFile.created_at).toLocaleDateString()}
                </dd>
              </div>
            </dl>
          </section>

          {/* Professional Access */}
          <section className="bg-card border-2 border-border rounded-2xl p-6" aria-labelledby="legal-team-heading">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <Briefcase className="h-5 w-5 text-cg-sage-dark" />
                <h2 id="legal-team-heading" className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Legal team</h2>
              </div>
              <Dialog open={isInviteProfOpen} onOpenChange={setIsInviteProfOpen}>
                <DialogTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label="Invite a professional">
                    <Plus className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-md">
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                      <Briefcase className="h-5 w-5 text-cg-sage-dark" />
                      Invite a professional
                    </DialogTitle>
                    <DialogDescription>
                      Invite an attorney, mediator, or other legal professional to see your Family File.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="prof-email">Professional&apos;s email</Label>
                      <Input autoComplete="email"
                        id="prof-email"
                        placeholder="attorney@lawfirm.com"
                        type="email"
                        value={profEmail}
                        onChange={(e) => setProfEmail(e.target.value)}
                        className="focus-visible:ring-cg-sage-dark"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full"
                      onClick={() => {
                        setIsInviteProfOpen(false);
                        router.push(`/find-professionals?familyFileId=${id}`);
                      }}
                    >
                      <Building2 className="h-4 w-4" />
                      Browse the firm directory instead
                    </Button>
                    {profInviteError && (
                      <Alert variant="destructive" role="alert">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>{profInviteError}</AlertDescription>
                      </Alert>
                    )}
                    {profInviteSuccess && (
                      <Alert className="bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle" role="status">
                        <CheckCircle className="h-4 w-4 text-cg-sage-dark" />
                        <AlertDescription>{profInviteSuccess}</AlertDescription>
                      </Alert>
                    )}
                  </div>
                  <DialogFooter className="gap-2">
                    <Button type="button" variant="ghost" onClick={() => setIsInviteProfOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      onClick={handleInviteProfessional}
                      disabled={isInvitingProf || !!profInviteSuccess}
                    >
                      {isInvitingProf ? (
                        <>
                          <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" aria-hidden="true" />
                          Sending invitation…
                        </>
                      ) : (
                        <>
                          <Send className="h-4 w-4" />
                          Send invitation
                        </>
                      )}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
            <div>
              {profActionError && (
                <Alert variant="destructive" role="alert" className="mb-4">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{profActionError}</AlertDescription>
                </Alert>
              )}

              {/* Pending Access Requests */}
              {pendingRequests.length > 0 && (
                <div className="mb-4 space-y-2">
                  <h3 className="text-sm font-medium text-muted-foreground">
                    Pending requests
                  </h3>
                  {pendingRequests.map((request) => {
                    const requestName = request.professional_name || request.professional_email || request.firm_name || 'this professional';
                    return (
                      <div
                        key={request.id}
                        className="flex items-center justify-between gap-2 p-3 rounded-xl border border-cg-amber-subtle bg-cg-amber-subtle"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Briefcase className="h-4 w-4 text-cg-amber-dark flex-shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium text-foreground text-sm truncate">
                              {request.professional_name || request.professional_email || request.firm_name}
                            </div>
                            {(request.professional_name || request.professional_email) && request.firm_name && (
                              <div className="text-sm text-muted-foreground">{request.firm_name}</div>
                            )}
                            {!request.professional_name && !request.professional_email && request.firm_name && (
                              <div className="text-sm text-muted-foreground">Firm invitation</div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Approve access for ${requestName}`}
                            className="text-cg-sage-dark hover:bg-cg-sage-subtle"
                            onClick={() => handleApproveRequest(request.id)}
                            disabled={isProcessingRequest === request.id}
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Decline access for ${requestName}`}
                            className="text-cg-error hover:bg-cg-error-subtle"
                            onClick={() => handleDeclineRequest(request.id)}
                            disabled={isProcessingRequest === request.id}
                          >
                            <XCircle className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Active Professionals */}
              {professionals.length === 0 && pendingRequests.length === 0 ? (
                <CGEmptyState
                  icon={<Briefcase className="h-6 w-6" />}
                  title="No professionals yet"
                  description="Attorneys or mediators you invite show up here."
                  size="sm"
                />
              ) : professionals.length > 0 ? (
                <ul className="space-y-2">
                  {professionals.map((prof) => (
                    <li
                      key={prof.assignment_id}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl hover:bg-muted/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Briefcase className="h-4 w-4 text-cg-sage-dark flex-shrink-0" />
                        <div className="min-w-0">
                          <div className="font-medium text-foreground text-sm truncate">
                            {prof.professional_name}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            {getProfessionalTypeLabel(prof.professional_type)}
                            {prof.firm_name && ` · ${prof.firm_name}`}
                          </div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove access for ${prof.professional_name}`}
                        className="text-muted-foreground hover:text-cg-error flex-shrink-0"
                        onClick={() => handleRevokeProfessionalAccess(prof.assignment_id)}
                        disabled={isRevokingAccess === prof.assignment_id}
                      >
                        <XCircle className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}

              {/* Find Professionals Link */}
              <Link
                href={`/find-professionals?familyFileId=${id}`}
                className="w-full mt-3 min-h-11 text-muted-foreground hover:text-foreground font-medium py-2 flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="h-4 w-4" />
                Browse the firm directory
              </Link>
            </div>
          </section>
        </div>
      </div>

      {/* Add child dialog */}
      <Dialog open={isAddChildOpen} onOpenChange={setIsAddChildOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add a child</DialogTitle>
            <DialogDescription>
              The other parent will be asked to approve this child&apos;s profile.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="add-child-first">First name</Label>
                <Input id="add-child-first" value={childFirst} onChange={(e) => setChildFirst(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="add-child-last">Last name</Label>
                <Input id="add-child-last" value={childLast} onChange={(e) => setChildLast(e.target.value)} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="add-child-dob">Date of birth</Label>
              <Input id="add-child-dob" type="date" value={childDob} onChange={(e) => setChildDob(e.target.value)} />
            </div>
            {addChildError && (
              <Alert variant="destructive" role="alert">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{addChildError}</AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsAddChildOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleAddChild} disabled={isAddingChild}>
              {isAddingChild ? 'Adding child…' : 'Add child'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function FamilyFileDetailPage() {
  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <PageContainer background="transparent">
          <FamilyFileDetailContent />
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
