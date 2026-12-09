'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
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
  ArrowLeft,
  Heart,
  ChevronRight,
  ListChecks,
} from 'lucide-react';
import {
  circleAPI,
  kidcomsAPI,
  familyFilesAPI,
  CircleContact,
  KidComsSession,
  KidComsSettings,
} from '@/lib/api';
import { IncomingCallBanner } from '@/components/kidcoms/incoming-call-banner';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { FeatureGate } from '@/components/feature-gate';

/* =============================================================================
   KidSpace Page - Video Communication Hub for Children
   ============================================================================= */

interface Child {
  id: string;
  first_name: string;
  preferred_name?: string;
  photo_url?: string;
}

export default function KidComsPage() {
  const params = useParams();
  const router = useRouter();
  const familyFileId = params.id as string;

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [familyTitle, setFamilyTitle] = useState<string>('');
  const [children, setChildren] = useState<Child[]>([]);
  const [selectedChild, setSelectedChild] = useState<Child | null>(null);
  const [contacts, setContacts] = useState<CircleContact[]>([]);
  const [sessions, setSessions] = useState<KidComsSession[]>([]);
  const [settings, setSettings] = useState<KidComsSettings | null>(null);
  const [isStartingSession, setIsStartingSession] = useState(false);

  // State is only set after the first await, inside promise callbacks, so this can run from an effect.
  function loadData() {
    return (async () => {
      const familyData = await familyFilesAPI.get(familyFileId);
      setFamilyTitle(familyData.title);
      setChildren(familyData.children || []);

      if (familyData.children && familyData.children.length > 0) {
        setSelectedChild(familyData.children[0]);
      }

      try {
        const settingsData = await kidcomsAPI.getSettings(familyFileId);
        setSettings(settingsData);
      } catch {
        // Settings may not exist yet
      }

      const sessionsData = await kidcomsAPI.listSessions(familyFileId, { limit: 10 });
      setSessions(sessionsData.items);
    })()
      .catch((err: unknown) => {
        console.error('Error loading KidSpace data:', err);
        setError("We couldn't load KidSpace. Check your connection and refresh the page.");
      })
      .finally(() => setIsLoading(false));
  }

  function loadChildData() {
    if (!selectedChild || !familyFileId) return;

    return circleAPI
      .list(familyFileId, { childId: selectedChild.id })
      .then((contactsData) => setContacts(contactsData.items))
      .catch((err: unknown) => {
        console.error('Error loading child data:', err);
      });
  }

  useEffect(() => {
    void loadData();
  }, [familyFileId]);

  useEffect(() => {
    if (selectedChild && familyFileId) {
      void loadChildData();
    }
  }, [selectedChild?.id]);

  async function startVideoCall(contactId?: string) {
    if (!selectedChild || !familyFileId) return;

    try {
      setIsStartingSession(true);
      const session = await kidcomsAPI.createSession({
        family_file_id: familyFileId,
        child_id: selectedChild.id,
        session_type: 'video_call',
        invited_contact_ids: contactId ? [contactId] : undefined,
      });

      router.push(`/family-files/${familyFileId}/kidcoms/session/${session.id}`);
    } catch (err) {
      console.error('Error starting session:', err);
      setError("We couldn't start the video call. Check your connection and try again.");
    } finally {
      setIsStartingSession(false);
    }
  }

  async function startVoiceCall(contactId?: string) {
    if (!selectedChild || !familyFileId) return;

    try {
      setIsStartingSession(true);
      const session = await kidcomsAPI.createSession({
        family_file_id: familyFileId,
        child_id: selectedChild.id,
        session_type: 'voice_call',
        invited_contact_ids: contactId ? [contactId] : undefined,
      });

      router.push(`/family-files/${familyFileId}/kidcoms/session/${session.id}?mode=voice`);
    } catch (err) {
      console.error('Error starting session:', err);
      setError("We couldn't start the voice call. Check your connection and try again.");
    } finally {
      setIsStartingSession(false);
    }
  }

  function getSessionStatusBadge(status: string) {
    switch (status) {
      case 'active':
        return <span className="inline-flex items-center px-2 py-1 rounded-md bg-cg-sage-subtle text-cg-sage-dark text-xs font-medium border border-cg-sage-subtle">Active</span>;
      case 'completed':
        return <span className="inline-flex items-center px-2 py-1 rounded-md bg-muted text-foreground text-xs font-medium border border-border">Completed</span>;
      case 'cancelled':
        return <span className="inline-flex items-center px-2 py-1 rounded-md bg-cg-error-subtle text-cg-error-dark text-xs font-medium border border-cg-error-subtle">Cancelled</span>;
      default:
        return <span className="inline-flex items-center px-2 py-1 rounded-md bg-cg-amber-subtle text-cg-amber-dark text-xs font-medium border border-cg-amber-subtle">Waiting</span>;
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
      case 'voice_call':
        return <Phone className="h-4 w-4" aria-hidden="true" />;
      default:
        return <Video className="h-4 w-4" aria-hidden="true" />;
    }
  }

  if (isLoading) {
    return (
      <ProtectedRoute>
        <div className="min-h-screen bg-background pb-20">
          <Navigation />
          <div className="flex flex-col items-center justify-center py-32" role="status">
            <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground font-medium">Loading KidSpace…</p>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20">
        <Navigation />

        <PageContainer background="transparent">
          {/* Feature Gate - KidSpace is part of Plus (Circle and watch together: Complete) */}
          <FeatureGate
            feature="kidspace"
            familyFileId={familyFileId}
            title="KidSpace"
            description="Give your children their own KidSpace login to chat, call, and play games with you, with ARIA monitoring every call. KidSpace is part of Plus."
            icon={Video}
          >
            {/* Incoming Call Banner */}
            <IncomingCallBanner familyFileId={familyFileId} />

            {/* Page Header */}
            <div className="flex items-start gap-4 mb-8">
            <Link
              href={`/family-files/${familyFileId}`}
              aria-label="Back to family file"
              className="w-11 h-11 rounded-lg hover:bg-muted flex items-center justify-center transition-colors mt-1 flex-shrink-0"
            >
              <ArrowLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </Link>
            <div className="flex-1">
              <h1 className="text-3xl font-bold text-foreground flex items-center gap-3" style={{ fontFamily: 'var(--font-serif)' }}>
                <Video className="h-6 w-6 text-cg-sage" aria-hidden="true" />
                KidSpace
              </h1>
              <p className="text-muted-foreground font-medium mt-1">
                Safe video communication for {familyTitle}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href={`/family-files/${familyFileId}/kidspace/setup`}>
                  <ListChecks className="h-4 w-4" aria-hidden="true" />
                  Set up KidSpace
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/family-files/${familyFileId}/kidspace/schedule`}>
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  Call times &amp; Goodnight
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/family-files/${familyFileId}/kidspace/activity`}>
                  <Heart className="h-4 w-4" aria-hidden="true" />
                  Activity
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/family-files/${familyFileId}/kidcoms/settings`}>
                  <Settings className="h-4 w-4" aria-hidden="true" />
                  KidSpace settings
                </Link>
              </Button>
            </div>
          </div>

          {/* Error */}
          {error && (
            <div role="alert" className="mb-6 bg-cg-error-subtle border border-cg-error-subtle rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <XCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
                <p className="text-cg-error-dark font-medium">{error}</p>
              </div>
            </div>
          )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Child Selection & Quick Actions */}
          <div className="lg:col-span-1 space-y-6">
            {/* Child Selector */}
            {children.length > 0 && (
              <div className="bg-card border border-border rounded-2xl p-6">
                <h2 className="text-lg font-bold text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>Choose a child</h2>
                <div className="space-y-2">
                  {children.map((child) => (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => setSelectedChild(child)}
                      aria-pressed={selectedChild?.id === child.id}
                      className={cn(
                        'w-full flex items-center gap-3 p-3 rounded-xl transition-colors border-2',
                        selectedChild?.id === child.id
                          ? 'bg-cg-sage/10 border-cg-sage/40'
                          : 'bg-muted border-border hover:border-cg-sage/30'
                      )}
                    >
                      <div aria-hidden="true" className={cn(
                        "w-10 h-10 rounded-full flex items-center justify-center font-bold",
                        selectedChild?.id === child.id
                          ? 'bg-cg-sage text-white'
                          : 'bg-muted text-muted-foreground'
                      )}>
                        {(child.preferred_name || child.first_name).charAt(0)}
                      </div>
                      <span className="font-bold text-foreground">
                        {child.preferred_name || child.first_name}
                      </span>
                      {selectedChild?.id === child.id && (
                        <CheckCircle className="h-5 w-5 text-cg-sage ml-auto" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Actions */}
            <div className="bg-card border border-border rounded-2xl p-6">
              <h2 className="text-lg font-bold text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>Quick actions</h2>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => startVideoCall()}
                  disabled={!selectedChild || isStartingSession}
                  className={cn(
                    'flex flex-col items-center p-4 rounded-xl transition-colors border-2',
                    'bg-cg-sage/10 border-cg-sage/30 hover:border-cg-sage/50',
                    'disabled:opacity-50 disabled:hover:border-cg-sage/30'
                  )}
                >
                  {isStartingSession ? (
                    <Loader2 className="h-8 w-8 text-cg-sage animate-spin" aria-hidden="true" />
                  ) : (
                    <Video className="h-8 w-8 text-cg-sage" aria-hidden="true" />
                  )}
                  <span className="mt-2 text-sm font-bold text-foreground">Start video call</span>
                </button>
                <button
                  type="button"
                  onClick={() => startVoiceCall()}
                  disabled={!selectedChild || isStartingSession}
                  className={cn(
                    'flex flex-col items-center p-4 rounded-xl transition-colors border-2',
                    'bg-cg-slate-subtle border-cg-slate-subtle hover:border-cg-slate',
                    'disabled:opacity-50 disabled:hover:border-cg-slate-subtle'
                  )}
                >
                  {isStartingSession ? (
                    <Loader2 className="h-8 w-8 text-cg-slate animate-spin" aria-hidden="true" />
                  ) : (
                    <Phone className="h-8 w-8 text-cg-slate" aria-hidden="true" />
                  )}
                  <span className="mt-2 text-sm font-bold text-cg-slate-dark">Start voice call</span>
                </button>
                <Link
                  href={`/family-files/${familyFileId}/my-circle`}
                  className={cn(
                    'flex flex-col items-center p-4 rounded-xl transition-colors border-2',
                    'bg-cg-amber-subtle border-cg-amber/30 hover:border-cg-amber/50'
                  )}
                >
                  <Heart className="h-8 w-8 text-cg-amber" aria-hidden="true" />
                  <span className="mt-2 text-sm font-bold text-cg-amber-dark">Circle</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    if (settings?.allowed_features?.chat) {
                      router.push(`/family-files/${familyFileId}/my-circle?tab=messages`);
                    }
                  }}
                  disabled={!settings?.allowed_features?.chat}
                  className={cn(
                    'flex flex-col items-center p-4 rounded-xl transition-colors border-2',
                    settings?.allowed_features?.chat
                      ? 'bg-cg-sage-subtle border-cg-sage-subtle hover:border-cg-sage'
                      : 'border-border bg-muted rounded-xl opacity-50 cursor-not-allowed'
                  )}
                >
                  <MessageCircle className={cn('h-8 w-8', settings?.allowed_features?.chat ? 'text-cg-sage-dark' : 'text-muted-foreground')} aria-hidden="true" />
                  <span className={cn('mt-2 text-sm font-bold', settings?.allowed_features?.chat ? 'text-cg-sage-dark' : 'text-muted-foreground')}>Open chat</span>
                </button>
              </div>
            </div>
          </div>

          {/* Center Column - Circle Contacts */}
          <div className="lg:col-span-1">
            <div className="bg-card border border-border rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold text-foreground flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Heart className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  Circle
                </h2>
                <Link
                  href={`/family-files/${familyFileId}/my-circle?tab=contacts`}
                  className="min-h-11 text-sm text-cg-sage hover:text-cg-sage-dark font-medium flex items-center gap-1"
                >
                  <Settings className="h-4 w-4" aria-hidden="true" />
                  Manage Circle
                </Link>
              </div>
              {contacts.length === 0 ? (
                <div className="text-center py-12">
                  <Users className="h-8 w-8 text-cg-sage mx-auto mb-4" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>No Circle contacts yet</h3>
                  <p className="text-muted-foreground mb-4">
                    Grandparents and other trusted adults you approve show up here, ready to call.
                  </p>
                  <Button asChild>
                    <Link href={`/family-files/${familyFileId}/my-circle`}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add a contact
                    </Link>
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {contacts.map((contact) => (
                    <div
                      key={contact.id}
                      className="flex items-center justify-between p-3 rounded-xl bg-muted hover:bg-muted transition-colors border border-border"
                    >
                      <div className="flex items-center gap-3">
                        <div aria-hidden="true" className="w-10 h-10 rounded-full bg-cg-sage-subtle flex items-center justify-center font-bold text-cg-sage-dark">
                          {contact.contact_name.charAt(0)}
                        </div>
                        <div>
                          <p className="font-bold text-foreground">{contact.contact_name}</p>
                          <p className="text-sm text-muted-foreground capitalize">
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
                            aria-label={`Start a video call with ${contact.contact_name}`}
                            className="w-11 h-11 flex items-center justify-center bg-cg-sage/10 hover:bg-cg-sage/20 text-cg-sage rounded-lg transition-colors disabled:opacity-50"
                          >
                            <Phone className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-sm px-2 py-1 rounded-md bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-subtle">Pending</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column - Recent Sessions */}
          <div className="lg:col-span-1 space-y-6">
            <div className="bg-card border border-border rounded-2xl p-6">
              <h2 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                <Clock className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                Recent sessions
              </h2>
              {sessions.length === 0 ? (
                <div className="text-center py-8">
                  <Clock className="h-6 w-6 text-muted-foreground mx-auto mb-3" aria-hidden="true" />
                  <p className="text-sm text-foreground mb-1 font-medium">No sessions yet</p>
                  <p className="text-sm text-muted-foreground">Calls and activities your child joins will show up here. Start a video call to begin.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {sessions.map((session) => {
                    const isJoinable = session.status === 'active' || session.status === 'waiting';
                    const rowContent = (
                      <>
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center">
                            {getSessionTypeIcon(session.session_type)}
                          </div>
                          <div className="text-left">
                            <p className="font-bold text-foreground">
                              {session.title || 'Video call'}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {session.started_at
                                ? new Date(session.started_at).toLocaleDateString()
                                : 'Scheduled'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {getSessionStatusBadge(session.status)}
                          {isJoinable && (
                            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          )}
                        </div>
                      </>
                    );
                    return isJoinable ? (
                      <Link
                        key={session.id}
                        href={`/family-files/${familyFileId}/kidcoms/session/${session.id}`}
                        className="w-full flex items-center justify-between p-3 rounded-xl transition-colors border-2 bg-cg-sage/10 border-cg-sage/30 hover:border-cg-sage/50"
                      >
                        {rowContent}
                      </Link>
                    ) : (
                      <div
                        key={session.id}
                        className="w-full flex items-center justify-between p-3 rounded-xl border-2 bg-muted border-border"
                      >
                        {rowContent}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Feature Status */}
            {settings && (
              <div className="bg-card border border-border rounded-2xl p-6">
                <h2 className="text-base font-bold text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>Enabled features</h2>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-center gap-2">
                    <div aria-hidden="true" className={cn(
                      'w-3 h-3 rounded-full',
                      settings.allowed_features.video ? 'bg-cg-sage' : 'bg-muted-foreground/30'
                    )} />
                    <span className="text-sm text-foreground font-medium">
                      Video: {settings.allowed_features.video ? 'On' : 'Off'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div aria-hidden="true" className={cn(
                      'w-3 h-3 rounded-full',
                      settings.allowed_features.chat ? 'bg-cg-sage' : 'bg-muted-foreground/30'
                    )} />
                    <span className="text-sm text-foreground font-medium">
                      Chat: {settings.allowed_features.chat ? 'On' : 'Off'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div aria-hidden="true" className={cn(
                      'w-3 h-3 rounded-full',
                      settings.allowed_features.theater ? 'bg-cg-sage' : 'bg-muted-foreground/30'
                    )} />
                    <span className="text-sm text-foreground font-medium">
                      Theater: {settings.allowed_features.theater ? 'On' : 'Off'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div aria-hidden="true" className={cn(
                      'w-3 h-3 rounded-full',
                      settings.allowed_features.arcade ? 'bg-cg-sage' : 'bg-muted-foreground/30'
                    )} />
                    <span className="text-sm text-foreground font-medium">
                      Arcade: {settings.allowed_features.arcade ? 'On' : 'Off'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
          </div>
          </FeatureGate>
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
