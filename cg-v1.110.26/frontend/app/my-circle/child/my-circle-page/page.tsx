'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { ARIAMascot } from '@/components/kidcoms/aria-mascot';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { KidSpaceHeader } from '@/components/kidcoms/kidspace-header';
import { kidcomsAPI, circleCallsAPI, ChildCallHistoryEntry } from '@/lib/api';
import { Phone, Video, MessageCircle, Camera, X, Check, Pencil, Loader2, Shield, Lock } from 'lucide-react';
import { ARIAHelper } from '@/components/kidcoms/aria-helper';
import { GoodnightLauncher } from '@/components/kidspace/goodnight-launcher';
import { callWindowsAPI, type ParentCallState } from '@/lib/call-windows';
import { hasSession } from '@/lib/participant-session';

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

interface ChildContact {
  contact_id: string;
  display_name: string;
  contact_type: 'parent_a' | 'parent_b' | 'circle';
  relationship?: string;
  can_video_call: boolean;
  can_voice_call: boolean;
  can_chat?: boolean;
}

// Local override stored in localStorage — child's side only
interface ContactOverride {
  nickname?: string;
  photoDataUrl?: string;
}

// Flat avatar fills; white initials are AA on each.
const AVATAR_COLORS = ['bg-kid-go', 'bg-kid-info', 'bg-kid-warm'];

function initialOf(name?: string) {
  return name?.trim().charAt(0).toUpperCase() || '?';
}

const OVERRIDES_KEY = 'kid_contact_overrides';

function getOverrides(): Record<string, ContactOverride> {
  try {
    if (typeof localStorage === 'undefined') return {};
    return JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}');
  } catch { return {}; }
}

function saveOverrides(map: Record<string, ContactOverride>) {
  localStorage.setItem(OVERRIDES_KEY, JSON.stringify(map));
}

function formatTimeAgo(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

export default function MyCirclePage() {
  const router = useRouter();
  const [userData, setUserData] = useState<ChildUserData | null>(null);
  const [contacts, setContacts] = useState<ChildContact[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isStartingCall, setIsStartingCall] = useState(false);
  // The server's own words when a call can't start (e.g. not call time yet).
  const [callNotice, setCallNotice] = useState<string | null>(null);
  const [callTimes, setCallTimes] = useState<ParentCallState[]>([]);
  const [goodnightMinutes, setGoodnightMinutes] = useState(10);
  const [overrides, setOverrides] = useState<Record<string, ContactOverride>>({});

  const [recentCalls, setRecentCalls] = useState<ChildCallHistoryEntry[]>([]);
  const [callsLoading, setCallsLoading] = useState(true);

  // Edit modal state
  const [editContact, setEditContact] = useState<ChildContact | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhoto, setEditPhoto] = useState<string | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const AVATAR_COLORS_LIST = AVATAR_COLORS;
  const userInitial = userData?.childName?.charAt(0).toUpperCase() || 'K';
  const avatarGradient = AVATAR_COLORS_LIST[(userData?.childName?.length || 0) % AVATAR_COLORS_LIST.length];

  useEffect(() => {
    validateAndLoadUser();
    setOverrides(getOverrides());
    loadRecentCalls();
  }, []);

  // Call times with each parent, and the Goodnight length (server decides).
  useEffect(() => {
    let cancelled = false;
    callWindowsAPI
      .childStatus()
      .then((st) => {
        if (cancelled) return;
        setCallTimes(st.parents);
        setGoodnightMinutes(st.goodnight_minutes);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadRecentCalls() {
    try {
      const history = await circleCallsAPI.getChildCallHistory(10);
      setRecentCalls(history);
    } catch (err) {
      console.error('Failed to load call history:', err);
    } finally {
      setCallsLoading(false);
    }
  }

  function validateAndLoadUser() {
    try {
      const signedIn = hasSession('child');
      const userStr = localStorage.getItem('child_user');
      const contactsStr = localStorage.getItem('child_contacts');

      if (!signedIn || !userStr) {
        router.push('/my-circle/child');
        return;
      }

      const user = JSON.parse(userStr) as ChildUserData;
      if (!user.familyFileId) {
        localStorage.clear();
        router.push('/my-circle/child');
        return;
      }

      setUserData(user);

      if (contactsStr) {
        try { setContacts(JSON.parse(contactsStr) as ChildContact[]); } catch { setContacts([]); }
      }

      setIsLoading(false);
    } catch (error) {
      console.error('Failed to load user:', error);
      localStorage.clear();
      router.push('/my-circle/child');
    }
  }

  async function handleCall(contact: ChildContact, type: 'video' | 'voice') {
    if (isStartingCall) return;
    setIsStartingCall(true);
    try {
      const response = await kidcomsAPI.createChildSession({
        contact_type: contact.contact_type,
        contact_id: contact.contact_id,
        session_type: (type === 'video' ? 'video_call' : 'voice_call') as 'video_call' | 'voice_call',
      });

      localStorage.setItem('child_call_session', JSON.stringify({
        sessionId: response.session_id,
        roomUrl: response.room_url,
        token: response.token,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        allowedFeatures: (response as any).allowed_features ?? null,
        participantName: response.participant_name,
        contactName: contact.display_name,
        callType: type,
      }));

      router.push(`/my-circle/child/call?session=${response.session_id}`);
    } catch (error) {
      console.error('Failed to start call:', error);
      // Show the server's own words (e.g. "It's not call time right now.
      // Next call time: 6:30 pm"); a generic line only when there are none.
      const serverText =
        error instanceof Error && typeof error.message === 'string' ? error.message : '';
      setCallNotice(
        serverText && !serverText.startsWith('API error') && serverText !== '[object Object]'
          ? serverText
          : `We couldn't reach ${contact.display_name} right now. Try again in a little while.`,
      );
      setIsStartingCall(false);
    }
  }

  // Open edit modal
  function openEdit(contact: ChildContact) {
    const override = overrides[contact.contact_id] || {};
    setEditContact(contact);
    setEditName(override.nickname || contact.display_name);
    setEditPhoto(override.photoDataUrl);
  }

  // Save edits to localStorage (child's side only)
  function saveEdit() {
    if (!editContact) return;
    const updated = {
      ...overrides,
      [editContact.contact_id]: {
        nickname: editName.trim() || editContact.display_name,
        photoDataUrl: editPhoto,
      },
    };
    setOverrides(updated);
    saveOverrides(updated);
    setEditContact(null);
  }

  // Handle image file upload
  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setEditPhoto(ev.target?.result as string);
    reader.readAsDataURL(file);
  }

  // Get display values (with local overrides applied)
  function getDisplayName(contact: ChildContact) {
    return overrides[contact.contact_id]?.nickname || contact.display_name;
  }
  function getDisplayPhoto(contact: ChildContact) {
    return overrides[contact.contact_id]?.photoDataUrl;
  }

  function getAvatarColor(contact: ChildContact) {
    const idx = contact.display_name.length % AVATAR_COLORS.length;
    return AVATAR_COLORS[idx];
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-kid-cream">
        <div className="text-center">
          <ARIAMascot state="loading" greeting="Getting your circle..." />
        </div>
      </div>
    );
  }

  if (contacts.length === 0) {
    return (
      <div className="min-h-screen pb-24 bg-kid-cream">
        <KidSpaceHeader
          title="My Circle"
          subtitle="Your people"
          userInitial={userInitial}
          avatarGradient={avatarGradient}
          sticky={false}
        />

        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-center px-6">
            <ARIAMascot state="idle" greeting="No one here yet" />
            <p className="mt-4 text-lg text-kid-muted max-w-sm mx-auto">
              Ask a grown-up to add the people you want to call.
            </p>
          </div>
        </div>

        <KidBottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24 bg-kid-cream text-kid-ink">
      {/* Header */}
      <KidSpaceHeader
        title="My Circle"
        subtitle={`${contacts.length} ${contacts.length === 1 ? 'person' : 'people'} in your circle`}
        userInitial={userInitial}
        avatarGradient={avatarGradient}
      />

      <main className="px-4 py-6">
        {/* ARIA safety note */}
        <div className="mb-4 flex items-center gap-2 px-1">
          <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-kid-go-wash border border-kid-line">
            <Shield className="w-5 h-5 text-kid-go" aria-hidden="true" />
            <span className="text-base font-semibold text-kid-go" style={{ fontFamily: 'var(--portal-font-body)' }}>
              ARIA helps keep your chats safe
            </span>
          </div>
        </div>

        {callNotice && (
          <div
            role="status"
            className="mb-4 flex items-start gap-3 rounded-kid bg-kid-info-wash border border-kid-line px-4 py-3"
          >
            <Phone className="w-5 h-5 mt-0.5 text-kid-info flex-shrink-0" aria-hidden="true" />
            <p className="flex-1 text-base text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>
              {callNotice}
            </p>
            <button
              type="button"
              onClick={() => setCallNotice(null)}
              className="kid-target rounded-full !p-1"
              aria-label="Close"
            >
              <X className="w-5 h-5 text-kid-muted" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="space-y-3">
          {contacts.map(contact => {
            const displayName = getDisplayName(contact);
            const photoUrl = getDisplayPhoto(contact);
            const avatarColor = getAvatarColor(contact);

            return (
              <div
                key={contact.contact_id}
                className="rounded-kid p-4 flex items-center gap-4 bg-kid-card border border-kid-line"
              >
                {/* Avatar — tap to edit */}
                <button
                  onClick={() => openEdit(contact)}
                  className="flex-shrink-0 relative kid-target rounded-full !p-0"
                  aria-label={`Edit ${displayName}`}
                >
                  <div className={`w-16 h-16 rounded-full overflow-hidden flex items-center justify-center ${avatarColor}`}>
                    {photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photoUrl} alt={displayName} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-2xl font-bold text-white" style={{ fontFamily: 'var(--portal-font-heading)' }} aria-hidden="true">
                        {initialOf(displayName)}
                      </span>
                    )}
                  </div>
                  <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-kid-card border border-kid-line flex items-center justify-center">
                    <Pencil className="w-4 h-4 text-kid-go" aria-hidden="true" />
                  </span>
                </button>

                {/* Name and relationship */}
                <div className="flex-1 min-w-0">
                  <h3 className="!text-xl font-bold truncate text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                    {displayName}
                  </h3>
                  {contact.relationship && (
                    <p className="text-base font-semibold capitalize truncate text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                      {contact.relationship.replace('_', ' ')}
                    </p>
                  )}
                  {overrides[contact.contact_id]?.nickname && (
                    <p className="text-base text-kid-go mt-0.5 flex items-center gap-1" style={{ fontFamily: 'var(--portal-font-body)' }}>
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                      Your name for them
                    </p>
                  )}
                </div>

                {/* Action buttons */}
                <div className="flex gap-2 flex-shrink-0">
                  {contact.can_chat && (
                    <button
                      onClick={() =>
                        router.push(
                          // Parents and the child share the family thread; the
                          // contact chat is only for approved Circle contacts.
                          contact.contact_type === 'circle'
                            ? `/my-circle/child/chat/${contact.contact_id}`
                            : '/my-circle/child/messages',
                        )
                      }
                      className="kid-target rounded-full !p-0 flex items-center justify-center bg-kid-warm hover:bg-kid-warm-hover transition-colors"
                      aria-label={`Message ${displayName}`}
                    >
                      <MessageCircle className="w-7 h-7 text-white" aria-hidden="true" />
                    </button>
                  )}

                  <button
                    onClick={() => handleCall(contact, 'voice')}
                    disabled={!contact.can_voice_call}
                    className={`kid-target rounded-full !p-0 flex items-center justify-center transition-colors ${contact.can_voice_call
                      ? 'bg-kid-go hover:bg-kid-go-hover'
                      : 'bg-kid-wash border border-kid-line cursor-not-allowed'
                      }`}
                    aria-label={`Call ${displayName}`}
                  >
                    <Phone className={`w-7 h-7 ${contact.can_voice_call ? 'text-white' : 'text-kid-muted'}`} aria-hidden="true" />
                  </button>

                  <button
                    onClick={() => handleCall(contact, 'video')}
                    disabled={!contact.can_video_call}
                    className={`kid-target rounded-full !p-0 flex items-center justify-center transition-colors ${contact.can_video_call
                      ? 'bg-kid-info hover:opacity-90'
                      : 'bg-kid-wash border border-kid-line cursor-not-allowed'
                      }`}
                    aria-label={`Video call ${displayName}`}
                  >
                    <Video className={`w-7 h-7 ${contact.can_video_call ? 'text-white' : 'text-kid-muted'}`} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Goodnight call with a parent (call times apply) */}
        {contacts.some((c) => c.contact_type !== 'circle') && callTimes.length > 0 && (
          <section className="mt-6 space-y-3" aria-labelledby="goodnight-heading">
            <h2
              id="goodnight-heading"
              className="text-xl font-bold text-kid-ink"
              style={{ fontFamily: 'var(--portal-font-heading)' }}
            >
              Goodnight call
            </h2>
            {contacts
              .filter((c) => c.contact_type === 'parent_a' || c.contact_type === 'parent_b')
              .map((c) => {
                const state = callTimes.find((p) => p.parent_id === c.contact_id);
                return (
                  <GoodnightLauncher
                    key={c.contact_id}
                    side="child"
                    contactType={c.contact_type as 'parent_a' | 'parent_b'}
                    parentId={c.contact_id}
                    parentName={getDisplayName(c)}
                    minutes={goodnightMinutes}
                    canCallNow={state ? state.can_call_now : true}
                    nextCallTime={state?.next_window_label}
                  />
                );
              })}
          </section>
        )}

        {/* Recent calls */}
        <section className="mt-10 pb-8">
          <h2 className="!text-2xl font-bold mb-4 px-1 text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
            Recent calls
          </h2>
          <div className="rounded-kid overflow-hidden bg-kid-card border border-kid-line">
            {callsLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-8 h-8 animate-spin text-kid-go" aria-label="Loading" />
              </div>
            ) : recentCalls.length === 0 ? (
              <div className="text-center py-8 px-4 bg-kid-wash">
                <Phone className="w-10 h-10 mx-auto mb-2 text-kid-warm" aria-hidden="true" />
                <p className="text-lg text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>
                  No calls yet. Tap someone above to call them.
                </p>
              </div>
            ) : (
              recentCalls.map((call) => {
                const initial = initialOf(call.contact_name);
                const colorIdx = (call.contact_name?.length || 0) % AVATAR_COLORS.length;
                const color = AVATAR_COLORS[colorIdx];
                const isVideo = call.call_type === 'video_call';
                const timeAgo = call.initiated_at ? formatTimeAgo(call.initiated_at) : '';

                return (
                  <div key={call.id} className="flex items-center gap-4 p-4 border-b border-kid-line last:border-0">
                    <div className={`w-12 h-12 rounded-2xl ${color} flex items-center justify-center flex-shrink-0`}>
                      <span className="text-white font-bold text-lg" style={{ fontFamily: 'var(--portal-font-heading)' }}>{initial}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold !text-lg text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>{call.contact_name}</h3>
                      <p className="text-base flex items-center gap-1.5 text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                        {isVideo ? <Video className="w-4 h-4" aria-hidden="true" /> : <Phone className="w-4 h-4" aria-hidden="true" />}
                        {isVideo ? 'Video call' : 'Voice call'}
                        {timeAgo && ` · ${timeAgo}`}
                        {call.duration_seconds && ` · ${Math.round(call.duration_seconds / 60)}m`}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </main>

      <KidBottomNav />

      {/* ── Edit contact sheet ── */}
      {editContact && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-[var(--portal-overlay)]"
          onClick={() => setEditContact(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Change how they look"
            className="w-full rounded-t-kid p-6 pb-safe bg-kid-card border-t border-kid-line shadow-md"
            onClick={e => e.stopPropagation()}
          >
            {/* Handle */}
            <div className="w-12 h-1.5 rounded-full mx-auto mb-5 bg-kid-line" />

            <h3 className="!text-2xl font-bold mb-1 text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
              Change how they look
            </h3>
            <p className="text-base mb-5 text-kid-muted flex items-center gap-1.5" style={{ fontFamily: 'var(--portal-font-body)' }}>
              <Lock className="w-4 h-4" aria-hidden="true" />
              Only you can see this
            </p>

            {/* Photo picker */}
            <div className="flex justify-center mb-6">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="relative !p-0 rounded-full"
                aria-label="Change photo"
              >
                <div className="w-24 h-24 rounded-full overflow-hidden bg-kid-go flex items-center justify-center">
                  {editPhoto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={editPhoto} alt="Preview" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-4xl font-bold text-white" style={{ fontFamily: 'var(--portal-font-heading)' }} aria-hidden="true">
                      {initialOf(editName || editContact.display_name)}
                    </span>
                  )}
                </div>
                <div className="absolute -bottom-1 -right-1 w-10 h-10 rounded-full bg-kid-info flex items-center justify-center border-2 border-kid-card">
                  <Camera className="w-5 h-5 text-white" aria-hidden="true" />
                </div>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleImageUpload}
              />
            </div>

            {/* Name input */}
            <div className="mb-6">
              <label className="text-base font-semibold mb-2 block text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>
                Nickname
              </label>
              <input aria-label="Nickname"
                type="text"
                value={editName}
                onChange={e => setEditName(e.target.value)}
                placeholder={editContact.display_name}
                className="w-full px-4 py-3 min-h-[56px] rounded-2xl text-lg bg-kid-card border border-kid-line text-kid-ink placeholder:text-kid-muted focus:outline-none focus:ring-2 focus:ring-kid-go"
                style={{ fontFamily: 'var(--portal-font-heading)' }}
                maxLength={30}
              />
            </div>

            {/* Action buttons */}
            <div className="flex gap-3">
              <button
                onClick={() => setEditContact(null)}
                className="kid-target rounded-kid flex-1 font-bold text-lg flex items-center justify-center gap-2 bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
                style={{ fontFamily: 'var(--portal-font-body)' }}
              >
                <X className="w-5 h-5" aria-hidden="true" /> Cancel
              </button>
              <button
                onClick={saveEdit}
                className="kid-target rounded-kid flex-1 bg-kid-go hover:bg-kid-go-hover text-white font-bold text-lg flex items-center justify-center gap-2 transition-colors"
                style={{ fontFamily: 'var(--portal-font-body)' }}
              >
                <Check className="w-5 h-5" aria-hidden="true" /> Save
              </button>
            </div>

            {/* Remove customization */}
            {(overrides[editContact.contact_id]?.nickname || overrides[editContact.contact_id]?.photoDataUrl) && (
              <button
                onClick={() => {
                  const updated = { ...overrides };
                  delete updated[editContact.contact_id];
                  setOverrides(updated);
                  saveOverrides(updated);
                  setEditContact(null);
                }}
                className="w-full mt-3 text-base text-kid-info hover:underline"
                style={{ fontFamily: 'var(--portal-font-body)' }}
              >
                Go back to how it was
              </button>
            )}
          </div>
        </div>
      )}

      {/* Calling overlay */}
      {isStartingCall && (
        <div className="fixed inset-0 bg-kid-cream flex items-center justify-center z-50" role="status">
          <div className="text-center">
            <ARIAMascot state="loading" greeting="Starting your call..." />
          </div>
        </div>
      )}
    </div>
  );
}
