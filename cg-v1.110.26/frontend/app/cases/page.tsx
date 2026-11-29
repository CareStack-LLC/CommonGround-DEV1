'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { casesAPI, Case } from '@/lib/api';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { PageContainer, EmptyState } from '@/components/layout';
import { Plus, MapPin, AlertCircle, Briefcase, Clock, CheckCircle, Mail, Send } from 'lucide-react';

function CasesListContent() {
  const { user } = useAuth();
  const router = useRouter();
  const [cases, setCases] = useState<Case[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showInvitationModal, setShowInvitationModal] = useState(false);
  const [selectedCaseForInvitation, setSelectedCaseForInvitation] = useState<Case | null>(null);
  const [invitationCode, setInvitationCode] = useState('');
  const [isAccepting, setIsAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  // Fetches without touching loading state synchronously, so it can run from an effect.
  const fetchCases = useCallback(async () => {
    try {
      const data = await casesAPI.list();
      setCases(data);
      setError(null);
    } catch (err: unknown) {
      console.error('Failed to load cases:', err);
      setError("We couldn't load your cases. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadCases = async () => {
    setIsLoading(true);
    setError(null);
    await fetchCases();
  };

  useEffect(() => {
    const run = async () => {
      await fetchCases();
    };
    void run();
  }, [fetchCases]);

  const closeInvitationDialog = () => {
    setShowInvitationModal(false);
    setSelectedCaseForInvitation(null);
    setInvitationCode('');
    setAcceptError(null);
  };

  const handleAcceptInvitation = async () => {
    if (!selectedCaseForInvitation || !invitationCode.trim()) {
      setAcceptError('Enter the invitation code the other parent sent you.');
      return;
    }

    try {
      setIsAccepting(true);
      setAcceptError(null);

      await casesAPI.acceptInvitation(selectedCaseForInvitation.id, invitationCode.trim());

      // Reload cases to show updated status
      await loadCases();

      // Close modal and reset
      setShowInvitationModal(false);
      setSelectedCaseForInvitation(null);
      setInvitationCode('');

      // Show success message or navigate to case
      router.push(`/cases/${selectedCaseForInvitation.id}`);
    } catch (err: unknown) {
      console.error('Failed to accept invitation:', err);
      setAcceptError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't accept this invitation. Check the code and try again."
      );
    } finally {
      setIsAccepting(false);
    }
  };

  const getUserRole = (caseItem: Case): 'petitioner' | 'respondent' | null => {
    if (!user || !caseItem.participants) return null;
    const participant = caseItem.participants.find(p => p.user_id === user.id);
    return participant?.role as 'petitioner' | 'respondent' | null;
  };

  const getStatusVariant = (status: string): 'success' | 'warning' | 'error' | 'secondary' => {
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

  const isParticipantActive = (caseItem: Case): boolean => {
    if (!user || !caseItem.participants) return false;
    const participant = caseItem.participants.find(p => p.user_id === user.id);
    return participant?.is_active ?? false;
  };

  // Cases I created (petitioner) that are still pending - waiting for other parent
  const sentInvitations = cases.filter(c =>
    c.status === 'pending' && getUserRole(c) === 'petitioner' && isParticipantActive(c)
  );

  // Cases I was invited to (respondent) that are pending - need to accept
  const receivedInvitations = cases.filter(c =>
    c.status === 'pending' && getUserRole(c) === 'respondent' && !isParticipantActive(c)
  );

  // Active cases (both parents have joined)
  const activeCases = cases.filter(c => c.status === 'active');

  return (
    <div className="min-h-screen bg-background pb-20 lg:pb-0">
      <Navigation />

      {/* Page Header */}
      <div className="border-b border-border bg-card">
        <PageContainer className="py-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-foreground flex items-center gap-2">
                <Briefcase className="h-8 w-8 text-cg-sage" aria-hidden="true" />
                My cases
              </h1>
              <p className="text-muted-foreground mt-1">
                Your cases and invitations from the other parent
              </p>
            </div>
            <Link href="/cases/new" className={buttonVariants({ className: 'flex items-center gap-2' })}>
              <Plus className="h-5 w-5" aria-hidden="true" />
              Create case
            </Link>
          </div>
        </PageContainer>
      </div>

      <PageContainer className="py-8">
        {/* Loading State */}
        {isLoading && (
          <div className="text-center py-12" role="status">
            <div className="animate-spin rounded-full h-10 w-10 border-2 border-primary border-t-transparent mx-auto" />
            <p className="mt-4 text-muted-foreground">Loading your cases…</p>
          </div>
        )}

        {/* Error State */}
        {error && (
          <Alert variant="destructive" className="mb-6">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>
              <div className="flex items-center justify-between">
                <span>{error}</span>
                <Button variant="outline" size="sm" onClick={loadCases}>
                  Try again
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {/* Invitations Section - Side by Side */}
        {!isLoading && !error && (sentInvitations.length > 0 || receivedInvitations.length > 0) && (
          <div className="mb-8">
            <h2 className="text-xl font-semibold text-foreground mb-6">Pending invitations</h2>
            <div className="grid gap-6 md:grid-cols-2">
              {/* Left: Sent Invitations */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <Send className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  <h3 className="text-lg font-semibold text-foreground">Invitations sent</h3>
                </div>
                <p className="text-sm text-muted-foreground mb-4">Cases you created</p>
                {sentInvitations.length > 0 ? (
                  <div className="space-y-3">
                    {sentInvitations.map((caseItem) => (
                      <Card key={caseItem.id} className="border-cg-sage/20 bg-cg-sage-subtle">
                        <CardContent className="py-4">
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <h4 className="font-semibold text-foreground mb-1">{caseItem.case_name}</h4>
                              <p className="text-sm text-muted-foreground flex items-center gap-1">
                                <MapPin className="h-4 w-4" aria-hidden="true" />
                                {caseItem.state}
                              </p>
                              <p className="text-sm text-cg-sage mt-1 flex items-center gap-1">
                                <Clock className="h-4 w-4" aria-hidden="true" />
                                Waiting for the other parent to join
                              </p>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => router.push(`/cases/${caseItem.id}`)}
                            >
                              View case
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <Card>
                    <CardContent className="py-8 text-center">
                      <p className="text-sm text-muted-foreground">No invitations sent. Cases you create show up here until the other parent joins.</p>
                    </CardContent>
                  </Card>
                )}
              </div>

              {/* Right: Received Invitations */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <Mail className="h-5 w-5 text-cg-amber" aria-hidden="true" />
                  <h3 className="text-lg font-semibold text-foreground">Invitations received</h3>
                </div>
                <p className="text-sm text-muted-foreground mb-4">Enter the code to join</p>
                {receivedInvitations.length > 0 ? (
                  <div className="space-y-3">
                    {receivedInvitations.map((caseItem) => (
                      <Card key={caseItem.id} className="border-cg-warning/20 bg-cg-warning-subtle">
                        <CardContent className="py-4">
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <h4 className="font-semibold text-foreground mb-1">{caseItem.case_name}</h4>
                              <p className="text-sm text-muted-foreground flex items-center gap-1">
                                <MapPin className="h-4 w-4" aria-hidden="true" />
                                {caseItem.state}
                              </p>
                              <p className="text-sm text-cg-amber mt-1">Needs the invitation code</p>
                            </div>
                            <Button
                              size="sm"
                              onClick={() => {
                                setSelectedCaseForInvitation(caseItem);
                                setShowInvitationModal(true);
                                setAcceptError(null);
                              }}
                            >
                              Enter code
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <Card>
                    <CardContent className="py-8 text-center">
                      <p className="text-sm text-muted-foreground">No invitations received. When the other parent invites you, it shows up here.</p>
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !error && cases.length === 0 && (
          <Card>
            <CardContent className="py-12">
              <EmptyState
                icon={Briefcase}
                title="No cases yet"
                description="Your cases will show up here. Create one to invite the other parent."
                action={{
                  label: "Create case",
                  onClick: () => router.push('/cases/new')
                }}
              />
            </CardContent>
          </Card>
        )}

        {/* Active Cases */}
        {!isLoading && !error && activeCases.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle className="h-5 w-5 text-cg-sage" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-foreground">Active cases</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-4">Cases where both parents have joined</p>
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {activeCases.map((caseItem) => (
                <Card key={caseItem.id}>
                  <CardHeader>
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <CardTitle className="text-xl">{caseItem.case_name}</CardTitle>
                        {caseItem.case_number && (
                          <p className="text-sm text-muted-foreground mt-1">
                            Case #{caseItem.case_number}
                          </p>
                        )}
                      </div>
                      <Badge variant={getStatusVariant(caseItem.status)}>
                        {caseItem.status}
                      </Badge>
                    </div>
                    <CardDescription className="mt-2">
                      <div className="flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <span className="text-sm">{caseItem.state}</span>
                      </div>
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="text-sm text-muted-foreground">
                      <p>Created: {new Date(caseItem.created_at).toLocaleDateString()}</p>
                      {caseItem.updated_at !== caseItem.created_at && (
                        <p>Updated: {new Date(caseItem.updated_at).toLocaleDateString()}</p>
                      )}
                    </div>
                    <div className="mt-4 pt-4 border-t border-border">
                      <Link href={`/cases/${caseItem.id}`} className={buttonVariants({ variant: 'outline', className: 'w-full' })}>
                      View case details
                    </Link>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* All Cases Grid (Fallback - if needed) */}
        {!isLoading && !error && cases.length > 0 && sentInvitations.length === 0 && receivedInvitations.length === 0 && activeCases.length === 0 && (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {cases.map((caseItem) => (
              <Card key={caseItem.id}>
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <CardTitle className="text-xl">{caseItem.case_name}</CardTitle>
                      {caseItem.case_number && (
                        <p className="text-sm text-muted-foreground mt-1">
                          Case #{caseItem.case_number}
                        </p>
                      )}
                    </div>
                    <Badge variant={getStatusVariant(caseItem.status)}>
                      {caseItem.status}
                    </Badge>
                  </div>
                  <CardDescription className="mt-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      <span className="text-sm">{caseItem.state}</span>
                    </div>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="text-sm text-muted-foreground">
                    <p>Created: {new Date(caseItem.created_at).toLocaleDateString()}</p>
                    {caseItem.updated_at !== caseItem.created_at && (
                      <p>Updated: {new Date(caseItem.updated_at).toLocaleDateString()}</p>
                    )}
                  </div>
                  <div className="mt-4 pt-4 border-t border-border">
                    <Link href={`/cases/${caseItem.id}`} className={buttonVariants({ variant: 'outline', className: 'w-full' })}>
                      View case details
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Invitation dialog */}
        <Dialog
          open={showInvitationModal && !!selectedCaseForInvitation}
          onOpenChange={(open) => {
            if (!open && !isAccepting) closeInvitationDialog();
          }}
        >
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Accept case invitation</DialogTitle>
              <DialogDescription>
                Enter the invitation code to join {selectedCaseForInvitation?.case_name}.
              </DialogDescription>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void handleAcceptInvitation();
              }}
            >
              <div>
                <label htmlFor="invitation-code" className="block text-sm font-medium text-foreground mb-2">
                  Invitation code
                </label>
                <input
                  id="invitation-code"
                  type="text"
                  value={invitationCode}
                  onChange={(e) => setInvitationCode(e.target.value)}
                  placeholder="Paste your invitation code here"
                  aria-describedby="invitation-code-hint"
                  className="w-full h-11 px-3 py-2 border border-border rounded-xl bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage"
                  disabled={isAccepting}
                />
                <p id="invitation-code-hint" className="text-sm text-muted-foreground mt-1">
                  The other parent sent you this code.
                </p>
              </div>

              {acceptError && (
                <Alert variant="destructive" role="alert">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  <AlertDescription>{acceptError}</AlertDescription>
                </Alert>
              )}

              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeInvitationDialog}
                  disabled={isAccepting}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isAccepting || !invitationCode.trim()}
                  className="flex-1"
                >
                  {isAccepting ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true"></div>
                      Accepting…
                    </>
                  ) : (
                    'Accept invitation'
                  )}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </PageContainer>
    </div>
  );
}

export default function CasesListPage() {
  return (
    <ProtectedRoute>
      <CasesListContent />
    </ProtectedRoute>
  );
}
