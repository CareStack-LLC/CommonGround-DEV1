'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { casesAPI, agreementsAPI, courtAccessAPI, Case, Agreement, AgreementQuickSummary, CourtAccessGrant, CourtRole } from '@/lib/api';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import {
  ArrowLeft,
  MapPin,
  Calendar,
  RefreshCw,
  FileText,
  MessageSquare,
  CalendarDays,
  Download,
  Users,
  AlertCircle,
  CheckCircle,
  Clock,
  Sparkles,
  ClipboardList,
  Scale,
  UserPlus,
  Shield,
  XCircle,
} from 'lucide-react';

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function CaseDetailsContent() {
  const params = useParams();
  const router = useRouter();
  const caseId = params.id as string;

  const [caseData, setCaseData] = useState<Case | null>(null);
  const [agreement, setAgreement] = useState<Agreement | null>(null);
  const [agreementSummary, setAgreementSummary] = useState<AgreementQuickSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingAgreement, setIsLoadingAgreement] = useState(false);
  const [isCreatingAgreement, setIsCreatingAgreement] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Invitation acceptance
  const [invitationToken, setInvitationToken] = useState('');
  const [isAccepting, setIsAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  // Builder choice modal
  const [showBuilderChoice, setShowBuilderChoice] = useState(false);

  // Court access
  const [courtGrants, setCourtGrants] = useState<CourtAccessGrant[]>([]);
  const [isLoadingGrants, setIsLoadingGrants] = useState(false);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<CourtRole>('gal');
  const [isInviting, setIsInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState(false);

  const loadCourtGrants = async () => {
    try {
      setIsLoadingGrants(true);
      const grants = await courtAccessAPI.listGrants(caseId, false);
      setCourtGrants(grants);
    } catch (err) {
      console.error('Failed to load court grants:', err);
      // Silently fail - it's ok if no grants exist
    } finally {
      setIsLoadingGrants(false);
    }
  };

  const handleInviteProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    setInviteSuccess(false);

    if (!inviteEmail.trim() || !inviteName.trim()) {
      setInviteError("Enter the professional's name and email to send the invitation.");
      return;
    }

    try {
      setIsInviting(true);
      await courtAccessAPI.inviteProfessional({
        case_id: caseId,
        professional_email: inviteEmail,
        professional_name: inviteName,
        role: inviteRole,
        authorization_type: 'parental_consent',
      });
      setInviteSuccess(true);
      setInviteEmail('');
      setInviteName('');
      setShowInviteForm(false);
      await loadCourtGrants();
    } catch (err: unknown) {
      console.error('Failed to invite professional:', err);
      setInviteError(errorText(err, "We couldn't send the invitation. Check the email address and try again."));
    } finally {
      setIsInviting(false);
    }
  };

  const handleRevokeGrant = async (grantId: string) => {
    if (!confirm('Remove this professional\'s access to the case? They will no longer be able to view it.')) return;

    try {
      await courtAccessAPI.revokeGrant(grantId, 'Revoked by parent');
      await loadCourtGrants();
    } catch (err: unknown) {
      console.error('Failed to revoke grant:', err);
      setError(errorText(err, "We couldn't remove this access. Try again in a moment."));
    }
  };

  const getRoleLabel = (role: string) => {
    const labels: Record<string, string> = {
      gal: 'Guardian ad Litem',
      attorney_petitioner: 'Attorney (Petitioner)',
      attorney_respondent: 'Attorney (Respondent)',
      mediator: 'Mediator',
      court_clerk: 'Court clerk',
      judge: 'Judge',
    };
    return labels[role] || role;
  };

  const getGrantStatusVariant = (status: string): 'default' | 'success' | 'warning' | 'error' | 'secondary' => {
    switch (status) {
      case 'active':
        return 'success';
      case 'pending_consent':
      case 'pending_verification':
        return 'warning';
      case 'expired':
      case 'revoked':
        return 'error';
      default:
        return 'secondary';
    }
  };

  const loadCase = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const data = await casesAPI.get(caseId);
      setCaseData(data);
    } catch (err: unknown) {
      console.error('Failed to load case:', err);
      setError("We couldn't load this case. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const loadAgreement = async () => {
    try {
      setIsLoadingAgreement(true);
      const agreements = await agreementsAPI.list(caseId);
      if (agreements.length > 0) {
        setAgreement(agreements[0]);
        // Try to get AI summary
        try {
          const summary = await agreementsAPI.getQuickSummary(agreements[0].id);
          setAgreementSummary(summary);
        } catch {
          // Summary may fail if AI is unavailable
        }
      }
    } catch (err: unknown) {
      console.error('Failed to load agreement:', err);
      // Silently fail - it's ok if no agreement exists
    } finally {
      setIsLoadingAgreement(false);
    }
  };

  useEffect(() => {
    const run = async () => {
      await Promise.all([loadCase(), loadAgreement(), loadCourtGrants()]);
    };
    void run();
  }, [caseId]);

  const handleAgreementAction = async () => {
    if (agreement) {
      // Agreement exists - navigate to it
      router.push(`/agreements/${agreement.id}`);
    } else {
      // No agreement - show choice modal
      setShowBuilderChoice(true);
    }
  };

  const createAgreementWithBuilder = async (useAria: boolean) => {
    try {
      setIsCreatingAgreement(true);
      setShowBuilderChoice(false);
      const newAgreement = await agreementsAPI.create({
        case_id: caseId,
        title: `${caseData?.case_name} - Parenting Agreement`,
        agreement_type: 'parenting_plan',
      });

      // Navigate to chosen builder
      if (useAria) {
        router.push(`/agreements/${newAgreement.id}/aria`);
      } else {
        router.push(`/agreements/${newAgreement.id}/builder-v2`);
      }
    } catch (err: unknown) {
      console.error('Failed to create agreement:', err);
      setError(errorText(err, "We couldn't start your agreement. Try again in a moment."));
      setIsCreatingAgreement(false);
    }
  };

  const handleAcceptInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    setAcceptError(null);

    if (!invitationToken.trim()) {
      setAcceptError('Enter the invitation code from your email.');
      return;
    }

    try {
      setIsAccepting(true);
      await casesAPI.acceptInvitation(caseId, invitationToken);

      // Reload case data to show updated status
      await loadCase();
      setInvitationToken('');
    } catch (err: unknown) {
      console.error('Failed to accept invitation:', err);
      setAcceptError(errorText(err, "That code didn't work. Check it against your email and try again."));
    } finally {
      setIsAccepting(false);
    }
  };

  const getStatusVariant = (status: string): 'default' | 'success' | 'warning' | 'error' | 'secondary' => {
    switch (status) {
      case 'active':
        return 'success';
      case 'pending':
        return 'warning';
      case 'suspended':
        return 'error';
      case 'closed':
        return 'secondary';
      default:
        return 'secondary';
    }
  };

  const getStatusMessage = (status: string) => {
    switch (status) {
      case 'active':
        return 'This case is active and both parents have joined.';
      case 'pending':
        return 'Waiting for the other parent to accept the invitation.';
      case 'suspended':
        return 'This case has been temporarily suspended.';
      case 'closed':
        return 'This case has been closed.';
      default:
        return '';
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <PageContainer>
        {/* Back Button */}
        <div className="mb-6">
          <Link href="/cases" className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'min-h-11' })}>
            <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
            Back to cases
          </Link>
        </div>

        {/* Loading State */}
        {isLoading && (
          <div className="text-center py-12" role="status">
            <div className="animate-spin rounded-full h-10 w-10 border-2 border-primary border-t-transparent mx-auto" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground">Loading case details…</p>
          </div>
        )}

        {/* Error State */}
        {error && (
          <Alert variant="destructive" className="mb-6">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>
              <div className="flex items-center justify-between gap-3">
                <span>{error}</span>
                <Button variant="outline" size="sm" onClick={loadCase}>
                  Try again
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {/* Case Details */}
        {!isLoading && !error && caseData && (
          <div className="space-y-6">
            {/* Case Header */}
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-1">
                      <CardTitle className="text-2xl">{caseData.case_name}</CardTitle>
                      <Badge variant={getStatusVariant(caseData.status)}>
                        {caseData.status.charAt(0).toUpperCase() + caseData.status.slice(1)}
                      </Badge>
                    </div>
                    {caseData.case_number && (
                      <p className="text-sm text-muted-foreground">
                        Case number: {caseData.case_number}
                      </p>
                    )}
                  </div>
                  <Button
                    onClick={handleAgreementAction}
                    disabled={isCreatingAgreement || isLoadingAgreement}
                  >
                    {isCreatingAgreement ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                        Creating agreement…
                      </>
                    ) : isLoadingAgreement ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                        Loading agreement…
                      </>
                    ) : agreement ? (
                      <>
                        <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                        View agreement
                      </>
                    ) : (
                      <>
                        <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                        Build agreement
                      </>
                    )}
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-6 text-sm text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    <span>State: {caseData.state}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4" aria-hidden="true" />
                    <span>Created: {new Date(caseData.created_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
                  </div>
                  {caseData.updated_at !== caseData.created_at && (
                    <div className="flex items-center gap-2">
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      <span>Updated: {new Date(caseData.updated_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
                    </div>
                  )}
                </div>

                {/* Status Message */}
                <Alert className="mt-4" variant={caseData.status === 'active' ? 'default' : caseData.status === 'pending' ? 'default' : 'destructive'}>
                  {caseData.status === 'active' ? (
                    <CheckCircle className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                  ) : caseData.status === 'pending' ? (
                    <Clock className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  )}
                  <AlertDescription>{getStatusMessage(caseData.status)}</AlertDescription>
                </Alert>
              </CardContent>
            </Card>

            {/* Agreement Glance (if exists) */}
            {agreement && (
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                      <CardTitle className="text-lg">{agreement.title}</CardTitle>
                    </div>
                    <Badge
                      variant={
                        agreement.status === 'approved'
                          ? 'success'
                          : agreement.status === 'pending_approval'
                          ? 'warning'
                          : 'secondary'
                      }
                    >
                      {agreement.status.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                    </Badge>
                  </div>
                  <CardDescription>
                    {agreement.status === 'draft' && 'Continue building your custody agreement'}
                    {agreement.status === 'pending_approval' && 'Waiting for both parents to approve'}
                    {agreement.status === 'approved' && 'Agreement is approved and court-ready'}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {/* AI Summary */}
                  {agreementSummary && (
                    <div className="space-y-4">
                      {/* Progress */}
                      <div>
                        <div className="flex justify-between text-sm mb-2">
                          <span className="text-muted-foreground">Completion</span>
                          <span className="font-medium">{agreementSummary.completion_percentage}%</span>
                        </div>
                        <div className="h-2 bg-secondary rounded-full overflow-hidden">
                          <div
                            className="h-full bg-cg-sage rounded-full transition-all duration-500"
                            style={{ width: `${agreementSummary.completion_percentage}%` }}
                          />
                        </div>
                      </div>

                      {/* Summary Text */}
                      <p className="text-muted-foreground leading-relaxed">
                        {agreementSummary.summary}
                      </p>

                      {/* Key Points */}
                      {agreementSummary.key_points.length > 0 && (
                        <div className="pt-2">
                          <p className="text-sm font-medium mb-2">Key points</p>
                          <ul className="space-y-1.5">
                            {agreementSummary.key_points.map((point, idx) => (
                              <li key={idx} className="flex items-start gap-2 text-sm">
                                <CheckCircle className="h-4 w-4 text-cg-sage mt-0.5 flex-shrink-0" aria-hidden="true" />
                                <span className="text-muted-foreground">{point}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* View Button */}
                      <Link
                        href={`/agreements/${agreement.id}`}
                        className={buttonVariants({ variant: 'outline', className: 'w-full mt-2' })}
                      >
                        View full agreement
                      </Link>
                    </div>
                  )}

                  {/* Fallback if no summary */}
                  {!agreementSummary && (
                    <Link
                      href={`/agreements/${agreement.id}`}
                      className={buttonVariants({ variant: 'outline', className: 'w-full' })}
                    >
                      {agreement.status === 'draft' ? 'Continue building' : 'View agreement'}
                    </Link>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Invitation Acceptance (only for pending cases) */}
            {caseData.status === 'pending' && (
              <Card className="border-cg-amber/30 bg-cg-amber-subtle">
                <CardHeader>
                  <CardTitle>Accept case invitation</CardTitle>
                  <CardDescription>
                    Enter the invitation code from your email to join this case
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleAcceptInvitation} className="space-y-4">
                    <div>
                      <Label htmlFor="invitationToken">Invitation code</Label>
                      <Input
                        id="invitationToken"
                        type="text"
                        placeholder="Code from your email"
                        value={invitationToken}
                        onChange={(e) => setInvitationToken(e.target.value)}
                        className="mt-1"
                        disabled={isAccepting}
                      />
                    </div>

                    {acceptError && (
                      <div role="alert" className="flex items-center gap-2 text-cg-error-dark text-sm">
                        <AlertCircle className="h-4 w-4" aria-hidden="true" />
                        {acceptError}
                      </div>
                    )}

                    <Button type="submit" disabled={isAccepting}>
                      {isAccepting ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                          Accepting…
                        </>
                      ) : (
                        'Accept invitation'
                      )}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}

            {/* Quick Actions (for active cases) */}
            {caseData.status === 'active' && (
              <Card>
                <CardHeader>
                  <CardTitle>Quick actions</CardTitle>
                  <CardDescription>
                    Manage your case and communicate with the other parent
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                    <Link
                      href={`/messages?case=${caseId}`}
                      className={buttonVariants({ variant: 'outline', className: 'h-auto py-6 flex flex-col items-center gap-2' })}
                    >
                      <MessageSquare className="h-8 w-8 text-cg-sage" aria-hidden="true" />
                      <span className="font-medium">Send message</span>
                      <span className="text-sm text-muted-foreground">ARIA helps keep it calm</span>
                    </Link>

                    <Link
                      href={`/schedule?case=${caseId}`}
                      className={buttonVariants({ variant: 'outline', className: 'h-auto py-6 flex flex-col items-center gap-2' })}
                    >
                      <CalendarDays className="h-8 w-8 text-cg-slate" aria-hidden="true" />
                      <span className="font-medium">View schedule</span>
                      <span className="text-sm text-muted-foreground">Parenting time calendar</span>
                    </Link>

                    <Link
                      href={`/cases/${caseId}/children`}
                      className={buttonVariants({ variant: 'outline', className: 'h-auto py-6 flex flex-col items-center gap-2' })}
                    >
                      <Users className="h-8 w-8 text-cg-sage-dark" aria-hidden="true" />
                      <span className="font-medium">Children and cubbies</span>
                      <span className="text-sm text-muted-foreground">Profiles and item tracking</span>
                    </Link>

                    <Link
                      href={`/cases/${caseId}/court-forms`}
                      className={buttonVariants({ variant: 'outline', className: 'h-auto py-6 flex flex-col items-center gap-2' })}
                    >
                      <Scale className="h-8 w-8 text-cg-slate" aria-hidden="true" />
                      <span className="font-medium">Court forms</span>
                      <span className="text-sm text-muted-foreground">FL-300, FL-311, FL-320</span>
                    </Link>

                    <Link
                      href={`/cases/${caseId}/exports`}
                      className={buttonVariants({ variant: 'outline', className: 'h-auto py-6 flex flex-col items-center gap-2' })}
                    >
                      <Download className="h-8 w-8 text-cg-sage" aria-hidden="true" />
                      <span className="font-medium">Export case</span>
                      <span className="text-sm text-muted-foreground">Court-ready exports</span>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Share with Court Section */}
            {caseData.status === 'active' && (
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Scale className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                      <CardTitle>Court and legal access</CardTitle>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => setShowInviteForm(!showInviteForm)}
                      aria-expanded={showInviteForm}
                      className="min-h-11"
                    >
                      <UserPlus className="h-4 w-4 mr-2" aria-hidden="true" />
                      Invite professional
                    </Button>
                  </div>
                  <CardDescription>
                    Grant secure, time-limited access to legal professionals
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Success message */}
                  {inviteSuccess && (
                    <Alert className="bg-cg-sage-subtle border-cg-sage/20" role="status">
                      <CheckCircle className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                      <AlertDescription className="text-cg-sage-dark">
                        Invitation sent. The professional gets access once they&apos;re verified.
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Invite Form */}
                  {showInviteForm && (
                    <Card className="border-cg-slate-subtle bg-cg-slate-subtle/50">
                      <CardContent className="pt-4">
                        <form onSubmit={handleInviteProfessional} className="space-y-4">
                          <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                              <Label htmlFor="inviteName">Professional&apos;s name *</Label>
                              <Input
                                id="inviteName"
                                type="text"
                                placeholder="Jane Smith"
                                value={inviteName}
                                onChange={(e) => setInviteName(e.target.value)}
                                className="mt-1"
                              />
                            </div>
                            <div>
                              <Label htmlFor="inviteEmail">Email address *</Label>
                              <Input autoComplete="off"
                                id="inviteEmail"
                                type="email"
                                placeholder="attorney@lawfirm.com"
                                value={inviteEmail}
                                onChange={(e) => setInviteEmail(e.target.value)}
                                className="mt-1"
                              />
                            </div>
                          </div>

                          <div>
                            <Label htmlFor="inviteRole">Role</Label>
                            <select
                              id="inviteRole"
                              value={inviteRole}
                              onChange={(e) => setInviteRole(e.target.value as CourtRole)}
                              className="mt-1 w-full h-11 rounded-md border border-input bg-background px-3 py-2 text-base"
                            >
                              <option value="gal">Guardian ad Litem (GAL)</option>
                              <option value="attorney_petitioner">Attorney (Petitioner)</option>
                              <option value="attorney_respondent">Attorney (Respondent)</option>
                              <option value="mediator">Mediator</option>
                              <option value="court_clerk">Court clerk</option>
                              <option value="judge">Judge</option>
                            </select>
                          </div>

                          {inviteError && (
                            <div role="alert" className="flex items-center gap-2 text-cg-error-dark text-sm">
                              <AlertCircle className="h-4 w-4" aria-hidden="true" />
                              {inviteError}
                            </div>
                          )}

                          <div className="flex gap-3">
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setShowInviteForm(false)}
                            >
                              Cancel
                            </Button>
                            <Button type="submit" disabled={isInviting}>
                              {isInviting ? (
                                <>
                                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                                  Sending invitation…
                                </>
                              ) : (
                                'Send invitation'
                              )}
                            </Button>
                          </div>
                        </form>
                      </CardContent>
                    </Card>
                  )}

                  {/* Existing Grants */}
                  {isLoadingGrants ? (
                    <div className="text-center py-4" role="status">
                      <div className="animate-spin rounded-full h-6 w-6 border-2 border-cg-slate border-t-transparent mx-auto" aria-hidden="true" />
                      <p className="text-sm text-muted-foreground mt-2">Loading who has access…</p>
                    </div>
                  ) : courtGrants.length > 0 ? (
                    <div className="space-y-3">
                      <h4 className="text-sm font-medium text-muted-foreground">Who has access</h4>
                      {courtGrants.map((grant) => (
                        <div
                          key={grant.id}
                          className="flex items-center justify-between p-4 bg-secondary/50 rounded-lg"
                        >
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-full bg-cg-slate-subtle flex items-center justify-center">
                              <Shield className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                            </div>
                            <div>
                              <p className="font-medium text-foreground">
                                {getRoleLabel(grant.role)}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                {grant.is_active
                                  ? `${grant.days_remaining} days remaining`
                                  : grant.status.replace(/_/g, ' ')}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant={getGrantStatusVariant(grant.status)}>
                              {grant.status.replace(/_/g, ' ')}
                            </Badge>
                            {grant.status === 'active' && (
                              <Button aria-label={`Remove access for ${getRoleLabel(grant.role)}`}
                                variant="ghost"
                                size="icon"
                                onClick={() => handleRevokeGrant(grant.id)}
                                className="text-cg-error-dark hover:text-cg-error-dark hover:bg-cg-error/10"
                              >
                                <XCircle className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-6 text-muted-foreground">
                      <Scale className="h-8 w-8 mx-auto mb-2 opacity-50" aria-hidden="true" />
                      <p className="text-sm">No court professionals have access yet.</p>
                      <p className="text-sm mt-1">
                        Invite a GAL, attorney, or mediator to give them secure read-only access.
                      </p>
                    </div>
                  )}

                  {/* Info about court portal */}
                  <div className="pt-4 border-t border-border">
                    <p className="text-sm text-muted-foreground">
                      Court professionals can access the case through the{' '}
                      <Link href="/court-portal" className="text-cg-slate hover:underline">
                        court portal
                      </Link>
                      . All access is time-limited, logged, and audited.
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Children Section */}
            {caseData.children && caseData.children.length > 0 && (
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Users className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                    <CardTitle>Children</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {caseData.children.map((child) => {
                      const age = Math.floor((new Date().getTime() - new Date(child.date_of_birth).getTime()) / (365.25 * 24 * 60 * 60 * 1000));
                      const initials = `${child.first_name.charAt(0)}${child.last_name.charAt(0)}`.toUpperCase();
                      return (
                        <div key={child.id} className="flex items-center gap-4 p-4 bg-secondary/50 rounded-lg">
                          <div className="h-12 w-12 rounded-full bg-cg-sage-subtle flex items-center justify-center">
                            <span className="text-base font-semibold text-cg-sage">{initials}</span>
                          </div>
                          <div>
                            <p className="font-medium text-foreground">
                              {child.first_name} {child.last_name}
                            </p>
                            <p className="text-sm text-muted-foreground">{age} years old</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Case Information */}
            <Card>
              <CardHeader>
                <CardTitle>Case information</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-sm font-medium text-muted-foreground">Case ID</dt>
                    <dd className="mt-1 text-sm text-foreground font-mono">{caseData.id}</dd>
                  </div>

                  {caseData.case_number && (
                    <div>
                      <dt className="text-sm font-medium text-muted-foreground">Court case number</dt>
                      <dd className="mt-1 text-sm text-foreground">{caseData.case_number}</dd>
                    </div>
                  )}

                  <div>
                    <dt className="text-sm font-medium text-muted-foreground">Jurisdiction</dt>
                    <dd className="mt-1 text-sm text-foreground">{caseData.state}</dd>
                  </div>

                  <div>
                    <dt className="text-sm font-medium text-muted-foreground">Status</dt>
                    <dd className="mt-1">
                      <Badge variant={getStatusVariant(caseData.status)}>
                        {caseData.status.charAt(0).toUpperCase() + caseData.status.slice(1)}
                      </Badge>
                    </dd>
                  </div>
                </dl>

                {caseData.invitation_token && caseData.status === 'pending' && (
                  <div className="mt-6 p-4 bg-cg-sage-subtle border border-cg-sage/20 rounded-lg">
                    <p className="text-sm font-medium text-foreground mb-2">Invitation code</p>
                    <code className="block p-2 bg-card border border-border rounded text-sm font-mono text-foreground break-all">
                      {caseData.invitation_token}
                    </code>
                    <p className="text-sm text-muted-foreground mt-2">
                      Share this code with the other parent so they can join the case
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* Builder choice dialog */}
        <Dialog
          open={showBuilderChoice}
          onOpenChange={(open) => {
            if (!isCreatingAgreement) setShowBuilderChoice(open);
          }}
        >
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Choose how to build your agreement</DialogTitle>
              <DialogDescription>
                Pick the way that works best for you.
              </DialogDescription>
            </DialogHeader>
              <div className="space-y-4">
                {/* ARIA Option */}
                <button
                  type="button"
                  onClick={() => createAgreementWithBuilder(true)}
                  disabled={isCreatingAgreement}
                  className="w-full p-6 border-2 border-cg-slate-subtle rounded-lg hover:border-cg-slate-light hover:bg-cg-slate-subtle transition-colors text-left group"
                >
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 bg-cg-slate rounded-full flex items-center justify-center text-white flex-shrink-0">
                      <Sparkles className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div className="flex-1">
                      <h3 className="text-lg font-semibold text-foreground mb-2 flex items-center gap-2">
                        Talk to ARIA
                        <Badge variant="default" size="sm">Recommended</Badge>
                      </h3>
                      <p className="text-muted-foreground text-sm mb-3">
                        Have a natural conversation about your custody arrangement. ARIA understands casual language and will guide you through everything.
                      </p>
                      <div className="text-sm text-muted-foreground">
                        <p className="font-medium text-cg-slate-dark mb-1">Best for:</p>
                        <ul className="list-disc list-inside space-y-1">
                          <li>People who prefer talking over forms</li>
                          <li>Complex or unique arrangements</li>
                          <li>Those who want conversational guidance</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </button>

                {/* Wizard Option */}
                <button
                  type="button"
                  onClick={() => createAgreementWithBuilder(false)}
                  disabled={isCreatingAgreement}
                  className="w-full p-6 border-2 border-cg-sage/20 rounded-lg hover:border-cg-sage/50 hover:bg-cg-sage-subtle transition-colors text-left group"
                >
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 bg-cg-sage rounded-full flex items-center justify-center flex-shrink-0">
                      <ClipboardList className="h-6 w-6 text-white" aria-hidden="true" />
                    </div>
                    <div className="flex-1">
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        Step-by-step wizard
                      </h3>
                      <p className="text-muted-foreground text-sm mb-3">
                        Fill out structured forms with clear sections. Good for straightforward arrangements.
                      </p>
                      <div className="text-sm text-muted-foreground">
                        <p className="font-medium text-cg-sage mb-1">Best for:</p>
                        <ul className="list-disc list-inside space-y-1">
                          <li>People who prefer forms and structure</li>
                          <li>Standard custody arrangements</li>
                          <li>Those who like to see progress step-by-step</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </button>

                {/* Cancel */}
                <div className="flex justify-end pt-4">
                  <Button
                    variant="outline"
                    onClick={() => setShowBuilderChoice(false)}
                    disabled={isCreatingAgreement}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
          </DialogContent>
        </Dialog>
      </PageContainer>
    </div>
  );
}

export default function CaseDetailsPage() {
  return (
    <ProtectedRoute>
      <CaseDetailsContent />
    </ProtectedRoute>
  );
}
