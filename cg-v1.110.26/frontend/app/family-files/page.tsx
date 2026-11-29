'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { familyFilesAPI, FamilyFile, FamilyFileInvitation } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import {
  CGCard,
  CGCardContent,
  CGBadge,
  CGEmptyState,
} from '@/components/cg';
import {
  Plus,
  FolderHeart,
  Users,
  Clock,
  CheckCircle,
  AlertCircle,
  Mail,
  FileText,
  Zap,
  Scale,
  MapPin,
} from 'lucide-react';

/* =============================================================================
   Family Files List Page - "The Sanctuary of Truth"
   Dashboard showing all family files with invitations
   ============================================================================= */

const fetchFamilyFiles = () =>
  Promise.all([familyFilesAPI.list(), familyFilesAPI.getInvitations()]);

function FamilyFilesContent() {
  const router = useRouter();
  const [familyFiles, setFamilyFiles] = useState<FamilyFile[]>([]);
  const [invitations, setInvitations] = useState<FamilyFileInvitation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAccepting, setIsAccepting] = useState<string | null>(null);

  const applyData = ([filesResponse, invitationsResponse]: Awaited<ReturnType<typeof fetchFamilyFiles>>) => {
    setFamilyFiles(filesResponse.items);
    setInvitations(invitationsResponse.items);
  };

  const handleLoadError = (err: unknown) => {
    console.error('Failed to load family files:', err);
    setError("We couldn't load your Family Files. Check your connection and refresh the page.");
  };

  const loadData = async () => {
    try {
      applyData(await fetchFamilyFiles());
    } catch (err: unknown) {
      handleLoadError(err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let alive = true;
    fetchFamilyFiles()
      .then((data) => alive && applyData(data))
      .catch((err) => alive && handleLoadError(err))
      .finally(() => alive && setIsLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const handleAcceptInvitation = async (id: string) => {
    try {
      setIsAccepting(id);
      await familyFilesAPI.acceptInvitation(id);
      setIsLoading(true);
      setError(null);
      await loadData();
      router.push(`/family-files/${id}`);
    } catch (err: unknown) {
      console.error('Failed to accept invitation:', err);
      setError("We couldn't accept this invitation. Try again, or ask the other parent to send a new one.");
    } finally {
      setIsAccepting(null);
    }
  };

  const getStatusBadge = (status: string, isComplete: boolean) => {
    if (status === 'court_linked') {
      return (
        <CGBadge variant="slate">
          <Scale className="h-3 w-3 mr-1" />
          Court linked
        </CGBadge>
      );
    }
    if (!isComplete) {
      return (
        <CGBadge variant="amber">
          <Clock className="h-3 w-3 mr-1" />
          Pending
        </CGBadge>
      );
    }
    return (
      <CGBadge className="bg-cg-sage-subtle text-cg-sage border-cg-sage/20">
        <CheckCircle className="h-3 w-3 mr-1" />
        Active
      </CGBadge>
    );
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

  // Get greeting based on time of day
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20" role="status">
        <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin" aria-hidden="true" />
        <p className="mt-4 text-muted-foreground font-medium">Loading your Family Files…</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground font-medium mb-1">{getGreeting()}</p>
          <h1 className="text-3xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Family Files</h1>
          <p className="text-muted-foreground font-medium mt-1">
            Everything you share with the other parent, in one place
          </p>
        </div>
        <Button asChild>
          <Link href="/family-files/new">
            <Plus className="h-4 w-4" />
            New Family File
          </Link>
        </Button>
      </div>

      {/* Error */}
      {error && (
        <CGCard variant="default" className="border-cg-error/30 bg-cg-error-subtle">
          <CGCardContent className="py-4">
            <div className="flex items-center gap-3" role="alert">
              <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" />
              <p className="text-cg-error font-medium">{error}</p>
            </div>
          </CGCardContent>
        </CGCard>
      )}

      {/* Pending Invitations */}
      {invitations.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Mail className="h-5 w-5 text-cg-sage" />
            <h2 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Pending invitations</h2>
          </div>
          <div className="space-y-3">
            {invitations.map((invitation) => (
              <div
                key={invitation.id}
                className="bg-card border-2 border-cg-sage/30 rounded-2xl p-6"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <FolderHeart className="h-6 w-6 text-cg-sage flex-shrink-0" />
                    <div>
                      <h3 className="font-bold text-foreground">{invitation.title}</h3>
                      <p className="text-sm text-muted-foreground font-medium">
                        {invitation.family_file_number} - Invited as {getRoleName(invitation.your_role)}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    onClick={() => handleAcceptInvitation(invitation.id)}
                    disabled={isAccepting === invitation.id}
                  >
                    {isAccepting === invitation.id ? (
                      <>
                        <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" aria-hidden="true" />
                        Joining…
                      </>
                    ) : (
                      'Accept and join'
                    )}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Family Files Grid */}
      {familyFiles.length === 0 && invitations.length === 0 ? (
        <CGCard variant="elevated" className="p-0">
          <CGEmptyState
            icon={<FolderHeart className="h-8 w-8" />}
            title="No Family Files yet"
            description="Your Family Files will show up here. Create one to add your children, schedule and agreements, then invite the other parent to join."
            action={{
              label: 'Create a Family File',
              onClick: () => router.push('/family-files/new'),
            }}
            size="lg"
          />
        </CGCard>
      ) : familyFiles.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <FolderHeart className="h-5 w-5 text-muted-foreground" />
            <h2 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Your Family Files</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {familyFiles.map((file) => (
              <Link
                key={file.id}
                href={`/family-files/${file.id}`}
                className="block bg-card border-2 border-border rounded-2xl hover:border-cg-sage/40 transition-colors p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderHeart className="h-6 w-6 text-cg-sage flex-shrink-0" />
                      <div className="min-w-0">
                        <h3 className="text-lg font-bold text-foreground truncate" style={{ fontFamily: 'var(--font-serif)' }}>{file.title}</h3>
                        <p className="text-sm text-muted-foreground font-medium">
                          {file.family_file_number}
                        </p>
                      </div>
                    </div>
                    {getStatusBadge(file.status, file.is_complete)}
                  </div>
                  <div className="space-y-3">
                    {/* Parents */}
                    <div className="flex items-center gap-2 text-sm">
                      <Users className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                      <span className="truncate">
                        {getRoleName(file.parent_a_role)}
                        {file.parent_b_id && (
                          <span className="text-muted-foreground"> & {getRoleName(file.parent_b_role)}</span>
                        )}
                        {!file.parent_b_id && file.parent_b_email && (
                          <span className="text-cg-amber ml-1">(invite pending)</span>
                        )}
                      </span>
                    </div>

                    {/* Location */}
                    {file.state && (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <MapPin className="h-4 w-4 flex-shrink-0" />
                        <span className="truncate">
                          {file.county && `${file.county}, `}{file.state}
                        </span>
                      </div>
                    )}

                    {/* Features */}
                    <div className="flex flex-wrap gap-2 pt-3 border-t border-border/50">
                      {file.has_court_case && (
                        <span className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-cg-slate-subtle text-cg-slate text-sm font-medium">
                          <Scale className="h-3 w-3" />
                          Court
                        </span>
                      )}
                      {file.can_create_shared_care_agreement && (
                        <span className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-cg-slate-subtle text-cg-slate text-sm font-medium">
                          <FileText className="h-3 w-3" />
                          SharedCare
                        </span>
                      )}
                      <span className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-cg-amber-subtle text-cg-amber text-sm font-medium">
                        <Zap className="h-3 w-3" />
                        QuickAccord
                      </span>
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function FamilyFilesPage() {
  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <PageContainer background="transparent">
          <FamilyFilesContent />
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
