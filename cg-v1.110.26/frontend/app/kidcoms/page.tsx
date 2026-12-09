'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Video,
  Users,
  Settings,
  Plus,
  Phone,
  Clock,
  CheckCircle,
  XCircle,
  Loader2,
  MessageCircle,
  Film,
  Gamepad2,
  PenTool,
  FolderHeart,
  ChevronLeft,
  Shield,
} from 'lucide-react';
import {
  circleAPI,
  kidcomsAPI,
  familyFilesAPI,
  CircleContact,
  KidComsSession,
  KidComsSettings,
} from '@/lib/api';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { LockedFeatureCard } from '@/components/locked-feature-card';
import { Button } from '@/components/ui/button';
import { useFeatureGate } from '@/hooks/use-feature-gate';

interface Child {
  id: string;
  first_name: string;
  preferred_name?: string;
  photo_url?: string;
}

interface FamilyFile {
  id: string;
  title: string;
  family_file_number: string;
  status: string;
  children?: Child[];
}

interface KidSpaceData {
  children: Child[];
  settings: KidComsSettings | null;
  sessions: KidComsSession[];
}

/** Load everything the KidSpace parent view needs for one family file. */
async function fetchKidSpaceData(familyFileId: string): Promise<KidSpaceData> {
  const familyData = await familyFilesAPI.get(familyFileId);

  let settings: KidComsSettings | null = null;
  try {
    settings = await kidcomsAPI.getSettings(familyFileId);
  } catch {
    // Settings may not exist yet
  }

  const sessionsData = await kidcomsAPI.listSessions(familyFileId, { limit: 10 });
  return {
    children: familyData.children || [],
    settings,
    sessions: sessionsData.items,
  };
}

/**
 * KidSpace - Safe Child Communication (parent view)
 *
 * Design Philosophy: Playful yet secure
 * - Friendly, approachable interface for child communication
 * - Clear parental controls and safety indicators
 * - Professional trust signals for parents
 */

function KidComsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const familyFileId = searchParams.get('case');

  // Feature gate check
  const { hasAccess, isLoading: featureLoading } = useFeatureGate('kidspace', { familyFileId });

  // Loading is derived: we're loading until the data for the current key arrives.
  const loadKey = `${familyFileId ?? ''}|${hasAccess}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = loadedKey !== loadKey;

  const [error, setError] = useState<string | null>(null);
  const [familyFiles, setFamilyFiles] = useState<FamilyFile[]>([]);
  const [children, setChildren] = useState<Child[]>([]);
  const [selectedChild, setSelectedChild] = useState<Child | null>(null);
  const [contacts, setContacts] = useState<CircleContact[]>([]);
  const [sessions, setSessions] = useState<KidComsSession[]>([]);
  const [settings, setSettings] = useState<KidComsSettings | null>(null);
  const [isStartingSession, setIsStartingSession] = useState(false);

  // Load family files if none selected, otherwise load family file data
  useEffect(() => {
    // Only load data if user has access
    if (!hasAccess) return;

    let cancelled = false;
    const key = `${familyFileId ?? ''}|${hasAccess}`;

    if (familyFileId) {
      fetchKidSpaceData(familyFileId)
        .then((data) => {
          if (cancelled) return;
          setError(null);
          setChildren(data.children);
          if (data.children.length > 0) setSelectedChild(data.children[0]);
          if (data.settings) setSettings(data.settings);
          setSessions(data.sessions);
        })
        .catch((err: unknown) => {
          console.error('Error loading KidSpace data:', err);
          if (!cancelled) setError("We couldn't load KidSpace. Refresh the page to try again.");
        })
        .finally(() => {
          if (!cancelled) setLoadedKey(key);
        });
    } else {
      familyFilesAPI
        .list()
        .then((response) => {
          if (cancelled) return;
          setError(null);
          setFamilyFiles(response.items || []);
        })
        .catch((err: unknown) => {
          console.error('Error loading family files:', err);
          if (!cancelled) setError("We couldn't load your family files. Refresh the page to try again.");
        })
        .finally(() => {
          if (!cancelled) setLoadedKey(key);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [familyFileId, hasAccess]);

  // Load circle contacts when a child is selected
  const selectedChildId = selectedChild?.id;
  useEffect(() => {
    if (!hasAccess || !selectedChildId || !familyFileId) return;

    let cancelled = false;
    circleAPI
      .list(familyFileId, { childId: selectedChildId })
      .then((contactsData) => {
        if (!cancelled) setContacts(contactsData.items);
      })
      .catch((err: unknown) => {
        console.error('Error loading child data:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedChildId, hasAccess, familyFileId]);

  // Feature gate - show locked card if user doesn't have access
  if (!featureLoading && !hasAccess) {
    return (
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <LockedFeatureCard
            feature="kidspace"
            title="KidSpace video calls"
            description="Give your children their own KidSpace login to chat, call, and play games with you, with ARIA monitoring every call. KidSpace is part of Plus. Circle contacts and watch together are part of Complete."
            icon={Video}
            requiredTier="plus"
          />
        </div>
      </div>
    );
  }

  function selectFamilyFile(id: string) {
    router.push(`/family-files/${id}/kidcoms`);
  }

  async function startVideoCall(contactId?: string, open?: 'chat' | 'theater' | 'arcade') {
    if (!selectedChild || !familyFileId) return;

    try {
      setIsStartingSession(true);
      const session = await kidcomsAPI.createSession({
        family_file_id: familyFileId,
        child_id: selectedChild.id,
        session_type: 'video_call',
        invited_contact_ids: contactId ? [contactId] : undefined,
      });

      // Navigate to the session
      router.push(`/kidcoms/${session.id}?case=${familyFileId}${open ? `&open=${open}` : ''}`);
    } catch (err) {
      console.error('Error starting session:', err);
      setError("We couldn't start the video call. Check your connection and try again.");
    } finally {
      setIsStartingSession(false);
    }
  }

  function getSessionStatus(status: string) {
    switch (status) {
      case 'active':
        return { icon: <Phone className="h-4 w-4 text-cg-sage animate-pulse motion-reduce:animate-none" aria-hidden="true" />, label: 'In progress' };
      case 'completed':
        return { icon: <CheckCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />, label: 'Ended' };
      case 'cancelled':
        return { icon: <XCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />, label: 'Cancelled' };
      default:
        return { icon: <Clock className="h-4 w-4 text-cg-amber" aria-hidden="true" />, label: 'Waiting' };
    }
  }

  function getSessionTypeIcon(type: string) {
    switch (type) {
      case 'theater':
        return <Film className="h-4 w-4" aria-hidden="true" />;
      case 'arcade':
        return <Gamepad2 className="h-4 w-4" aria-hidden="true" />;
      case 'whiteboard':
        return <PenTool className="h-4 w-4" aria-hidden="true" />;
      default:
        return <Video className="h-4 w-4" aria-hidden="true" />;
    }
  }

  const errorBanner = error ? (
    <div role="alert" className="flex items-center gap-3 p-4 bg-cg-error-subtle border border-cg-error/30 rounded-xl">
      <XCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
      <p className="text-sm text-cg-error-dark font-medium">{error}</p>
    </div>
  ) : null;

  if (!familyFileId) {
    return (
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="space-y-8">
            {/* Page Header */}
            <header className="text-center">
              <Video className="h-10 w-10 text-[var(--portal-primary)] mx-auto mb-4" aria-hidden="true" />
              <h1 className="text-3xl font-bold text-foreground mb-2">KidSpace</h1>
              <p className="text-muted-foreground">Safe video calls with your Circle</p>
            </header>

            {errorBanner && <div className="max-w-2xl mx-auto">{errorBanner}</div>}

            {/* Select Family File */}
            <div className="bg-card rounded-2xl border-2 border-border p-8 text-center max-w-4xl mx-auto">
              <FolderHeart className="h-12 w-12 text-[var(--portal-primary)] mx-auto mb-6" aria-hidden="true" />
              <h2 className="text-2xl font-bold text-foreground mb-2">Choose a family file</h2>
              <p className="text-muted-foreground mb-8">Pick the family file you want to open KidSpace for</p>

              {isLoading ? (
                <div className="flex flex-col items-center gap-3 py-8" role="status">
                  <div className="w-12 h-12 border-3 border-[var(--portal-primary)] border-t-transparent rounded-full animate-spin" aria-hidden="true" />
                  <span className="text-muted-foreground">Loading your family files…</span>
                </div>
              ) : familyFiles.length === 0 ? (
                <div className="py-4">
                  <p className="text-muted-foreground mb-6">
                    You don&apos;t have any family files yet. Create one to set up KidSpace for your children.
                  </p>
                  <Button type="button" onClick={() => router.push('/family-files/new')}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Create a family file
                  </Button>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 text-left">
                  {familyFiles.map((ff) => (
                    <button
                      type="button"
                      key={ff.id}
                      onClick={() => selectFamilyFile(ff.id)}
                      className="
                        bg-card border-2 border-border rounded-2xl p-5 text-left
                        hover:border-[var(--portal-primary)]/30 transition-colors
                        group
                      "
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <h3 className="font-semibold text-foreground mb-1 group-hover:text-[var(--portal-primary)] transition-colors">{ff.title}</h3>
                          <p className="text-sm text-muted-foreground font-medium">{ff.family_file_number}</p>
                        </div>
                        <span className={`px-2.5 py-1 text-xs rounded-full font-semibold capitalize ${
                          ff.status === 'active'
                            ? 'bg-cg-sage-subtle text-cg-sage-dark'
                            : 'bg-muted text-muted-foreground'
                        }`}>
                          {ff.status}
                        </span>
                      </div>
                      {ff.children && ff.children.length > 0 && (
                        <div className="mt-4 flex items-center gap-2 text-foreground">
                          <Users className="h-4 w-4" aria-hidden="true" />
                          <span className="font-medium">
                            {ff.children.length} {ff.children.length === 1 ? 'child' : 'children'}
                          </span>
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <div className="flex flex-col items-center justify-center py-20" role="status">
          <Loader2 className="h-10 w-10 text-[var(--portal-primary)] animate-spin" aria-hidden="true" />
          <p className="mt-6 text-muted-foreground font-medium">Loading KidSpace…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />

      {/* Page Header */}
      <header className="border-b border-[var(--portal-primary)]/20 bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => router.push('/dashboard')}
                className="h-11 w-11 -ml-2 inline-flex items-center justify-center rounded-xl hover:bg-[var(--portal-primary)]/10 transition-colors"
                aria-label="Back to dashboard"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <Video className="h-6 w-6 text-[var(--portal-primary)]" aria-hidden="true" />
              <div>
                <h1 className="text-3xl font-bold text-foreground">KidSpace</h1>
                <p className="text-muted-foreground">Safe video calls with your Circle</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => router.push(`/kidcoms/settings?case=${familyFileId}`)}
              className="h-11 w-11 inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-colors"
              aria-label="KidSpace settings"
            >
              <Settings className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {errorBanner && <div className="mb-6">{errorBanner}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Child Selection & Quick Actions */}
          <div className="lg:col-span-1 space-y-6">
            {/* Child Selector */}
            {children.length > 0 && (
              <div className="bg-card rounded-2xl border-2 border-border p-5">
                <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
                  <Shield className="h-4 w-4 text-[var(--portal-primary)]" aria-hidden="true" />
                  Choose a child
                </h3>
                <div className="space-y-2">
                  {children.map((child) => (
                    <button
                      type="button"
                      key={child.id}
                      onClick={() => setSelectedChild(child)}
                      aria-pressed={selectedChild?.id === child.id}
                      className={`
                        w-full flex items-center gap-3 p-3 rounded-xl transition-colors
                        ${selectedChild?.id === child.id
                          ? 'bg-[var(--portal-primary)]/10 border-2 border-[var(--portal-primary)]/40'
                          : 'bg-muted hover:bg-muted/80 border-2 border-transparent'
                        }
                      `}
                    >
                      <div className="w-11 h-11 rounded-full bg-[var(--portal-primary)] flex items-center justify-center text-white font-bold" aria-hidden="true">
                        {(child.preferred_name || child.first_name)[0]}
                      </div>
                      <span className="font-semibold text-foreground">
                        {child.preferred_name || child.first_name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Actions */}
            <div className="bg-card rounded-2xl border-2 border-border p-5">
              <h3 className="text-sm font-semibold text-foreground mb-4">Quick actions</h3>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => startVideoCall()}
                  disabled={!selectedChild || isStartingSession}
                  className="
                    flex flex-col items-center p-4 rounded-xl transition-colors
                    bg-[var(--portal-primary)] hover:bg-[var(--portal-primary-hover)] text-white
                    disabled:opacity-50 disabled:cursor-not-allowed
                  "
                >
                  {isStartingSession ? (
                    <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
                  ) : (
                    <Video className="h-8 w-8" aria-hidden="true" />
                  )}
                  <span className="mt-2 text-sm font-semibold">
                    {isStartingSession ? 'Starting call…' : 'Start video call'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => startVideoCall(undefined, 'chat')}
                  disabled={!selectedChild || isStartingSession}
                  className="flex flex-col items-center p-4 bg-muted hover:bg-muted/80 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <MessageCircle className="h-8 w-8 text-[var(--portal-primary)]" aria-hidden="true" />
                  <span className="mt-2 text-sm font-medium text-foreground">Chat</span>
                  <span className="text-sm text-muted-foreground mt-0.5">In a video call</span>
                </button>
                <button
                  type="button"
                  onClick={() => startVideoCall(undefined, 'theater')}
                  disabled={!selectedChild || isStartingSession}
                  className="flex flex-col items-center p-4 bg-muted hover:bg-muted/80 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Film className="h-8 w-8 text-[var(--portal-primary)]" aria-hidden="true" />
                  <span className="mt-2 text-sm font-medium text-foreground">Theater</span>
                  <span className="text-sm text-muted-foreground mt-0.5">Watch together</span>
                </button>
                <button
                  type="button"
                  onClick={() => startVideoCall(undefined, 'arcade')}
                  disabled={!selectedChild || isStartingSession}
                  className="flex flex-col items-center p-4 bg-muted hover:bg-muted/80 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Gamepad2 className="h-8 w-8 text-[var(--portal-primary)]" aria-hidden="true" />
                  <span className="mt-2 text-sm font-medium text-foreground">Arcade</span>
                  <span className="text-sm text-muted-foreground mt-0.5">Play together</span>
                </button>
              </div>
            </div>
          </div>

          {/* Center Column - Circle Contacts */}
          <div className="lg:col-span-1">
            <div className="bg-card rounded-2xl border-2 border-border p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-foreground">Circle</h3>
                <button
                  type="button"
                  onClick={() => router.push(`/kidcoms/circle?case=${familyFileId}`)}
                  className="
                    min-h-11 flex items-center gap-1.5 px-3 py-1.5 text-sm
                    bg-[var(--portal-primary)]/10 text-[var(--portal-primary)] rounded-lg
                    hover:bg-[var(--portal-primary)]/20 transition-colors font-medium
                  "
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add contact</span>
                </button>
              </div>

              {contacts.length === 0 ? (
                <div className="text-center py-12">
                  <Users className="h-10 w-10 text-[var(--portal-primary)] mx-auto mb-4" aria-hidden="true" />
                  <p className="font-semibold text-foreground mb-1">No Circle contacts yet</p>
                  <p className="text-muted-foreground">
                    Trusted adults you add show up here, ready for video calls.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {contacts.map((contact) => (
                    <li
                      key={contact.id}
                      className="flex items-center justify-between p-3 bg-muted rounded-xl border border-border hover:border-[var(--portal-primary)]/20 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-[var(--portal-primary)] flex items-center justify-center text-white font-bold" aria-hidden="true">
                          {contact.contact_name[0]}
                        </div>
                        <div>
                          <p className="font-semibold text-foreground">{contact.contact_name}</p>
                          <p className="text-sm text-muted-foreground capitalize font-medium">
                            {contact.relationship_type.replace('_', ' ')}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {contact.can_communicate ? (
                          <button
                            type="button"
                            onClick={() => startVideoCall(contact.id)}
                            disabled={isStartingSession}
                            aria-label={`Video call ${contact.contact_name}`}
                            className="
                              h-11 w-11 inline-flex items-center justify-center bg-cg-sage-subtle hover:bg-cg-sage/20 rounded-full
                              transition-colors
                            "
                          >
                            <Phone className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-xs text-cg-amber-dark bg-cg-amber-subtle px-2.5 py-1 rounded-full font-semibold">
                            Pending
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Right Column - Recent Sessions */}
          <div className="lg:col-span-1 space-y-6">
            <div className="bg-card rounded-2xl border-2 border-border p-5">
              <h3 className="text-lg font-bold text-foreground mb-4">Recent calls</h3>

              {sessions.length === 0 ? (
                <div className="text-center py-12">
                  <Clock className="h-10 w-10 text-[var(--portal-primary)] mx-auto mb-4" aria-hidden="true" />
                  <p className="font-semibold text-foreground mb-1">No calls yet</p>
                  <p className="text-muted-foreground">
                    Calls you start show up here.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {sessions.map((session) => {
                    const isJoinable = session.status === 'active' || session.status === 'waiting';
                    const status = getSessionStatus(session.status);
                    const body = (
                      <>
                        <div className="flex items-center gap-3">
                          <div className="p-2 bg-card rounded-lg">
                            {getSessionTypeIcon(session.session_type)}
                          </div>
                          <div className="text-left">
                            <p className="font-semibold text-foreground">
                              {session.title || 'Video call'}
                            </p>
                            <p className="text-sm text-muted-foreground font-medium">
                              {session.started_at
                                ? new Date(session.started_at).toLocaleDateString()
                                : 'Scheduled'}
                            </p>
                          </div>
                        </div>
                        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                          {status.icon}
                          <span className="sr-only">{status.label}</span>
                        </span>
                      </>
                    );

                    return (
                      <li key={session.id}>
                        {isJoinable ? (
                          <button
                            type="button"
                            onClick={() => router.push(`/kidcoms/${session.id}?case=${familyFileId}`)}
                            className="w-full flex items-center justify-between p-3 rounded-xl transition-colors bg-[var(--portal-primary)]/5 hover:bg-[var(--portal-primary)]/10 border border-[var(--portal-primary)]/20"
                          >
                            {body}
                          </button>
                        ) : (
                          <div className="w-full flex items-center justify-between p-3 rounded-xl bg-muted border border-border">
                            {body}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Feature Status */}
            {settings && (
              <div className="bg-card rounded-2xl border-2 border-border p-5">
                <h3 className="text-sm font-semibold text-foreground mb-4">Features</h3>
                <ul className="grid grid-cols-2 gap-3 text-sm">
                  {([
                    ['Video', settings.allowed_features.video],
                    ['Chat', settings.allowed_features.chat],
                    ['Theater', settings.allowed_features.theater],
                    ['Arcade', settings.allowed_features.arcade],
                  ] as const).map(([label, enabled]) => (
                    <li key={label} className="flex items-center gap-2">
                      {enabled ? (
                        <CheckCircle className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      )}
                      <span className="text-foreground font-medium">
                        {label}
                        <span className="sr-only">{enabled ? ' on' : ' off'}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default function KidComsPage() {
  return (
    <ProtectedRoute>
      <Suspense fallback={
        <div className="min-h-screen bg-background">
          <Navigation />
          <div className="flex flex-col items-center justify-center py-20" role="status">
            <Loader2 className="h-10 w-10 text-[var(--portal-primary)] animate-spin" aria-hidden="true" />
            <p className="mt-6 text-muted-foreground font-medium">Loading KidSpace…</p>
          </div>
        </div>
      }>
        <KidComsContent />
      </Suspense>
    </ProtectedRoute>
  );
}
