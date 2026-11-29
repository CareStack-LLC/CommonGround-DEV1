'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Video,
  Phone,
  MessageCircle,
  Film,
  LogOut,
  Loader2,
  Users,
  Clock,
  Calendar,
  Shield,
  ChevronRight,
  Sparkles,
  Star,
  Lock,
  Eye,
  HandHeart,
  Sun,
  Moon,
  Monitor,
  Camera,
  Pencil,
  Check,
  X,
  UserRound,
  AlertCircle,
} from 'lucide-react';
import {
  myCircleAPI,
  circleCallsAPI,
  circleParentMessagesAPI,
  CirclePermission,
  IncomingCall,
  ContactSideThreadInfo,
} from '@/lib/api';
import IncomingCallAlert from '@/components/my-circle/incoming-call-alert';
import { CircleCallConsentDialog } from '@/components/my-circle/circle-call-consent-dialog';
import { circleConsentAPI, isConsentRequiredError } from '@/lib/circle-consent-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { DARK_MODE_ENABLED } from '@/lib/theme';

/* =============================================================================
   CommonGround SVG Logo — same logo used across the entire platform
   Two parents (teal + blue) above a child (gold) connected by a golden arch
   ============================================================================= */
function CommonGroundLogo({ size = 48 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      className="flex-shrink-0"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cg-dash-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--cg-slate-subtle)" />
          <stop offset="100%" stopColor="var(--border)" />
        </linearGradient>
        <linearGradient id="cg-dash-pa" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--cg-sage-light)" />
          <stop offset="100%" stopColor="var(--cg-sage)" />
        </linearGradient>
        <linearGradient id="cg-dash-pb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--cg-slate-light)" />
          <stop offset="100%" stopColor="var(--cg-slate)" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="120" fill="url(#cg-dash-bg)" />
      {/* Left parent */}
      <circle cx="168" cy="148" r="48" fill="url(#cg-dash-pa)" />
      <path d="M118 218 Q168 258 218 218" stroke="url(#cg-dash-pa)" strokeWidth="16" strokeLinecap="round" fill="none" />
      {/* Right parent */}
      <circle cx="344" cy="148" r="48" fill="url(#cg-dash-pb)" />
      <path d="M294 218 Q344 258 394 218" stroke="url(#cg-dash-pb)" strokeWidth="16" strokeLinecap="round" fill="none" />
      {/* Golden arch */}
      <path d="M218 168 Q256 104 294 168" stroke="var(--cg-amber)" strokeWidth="10" strokeLinecap="round" fill="none" opacity="0.95" />
      {/* Child */}
      <circle cx="256" cy="330" r="38" fill="var(--cg-amber)" />
      <path d="M218 382 Q256 414 294 382" stroke="var(--cg-amber)" strokeWidth="12" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/* =============================================================================
   Theme Toggle — mirrors parent-side theme system using cg_theme_preference
   ============================================================================= */
type ThemePreference = 'light' | 'dark' | 'system';

function readThemePreference(): ThemePreference {
  try {
    if (typeof localStorage === 'undefined') return 'system';
    return (localStorage.getItem('cg_theme_preference') as ThemePreference | null) || 'system';
  } catch {
    return 'system';
  }
}

function applyTheme(pref: ThemePreference) {
  const root = document.documentElement;
  if (!DARK_MODE_ENABLED) {
    root.classList.remove('dark');
    return;
  }
  if (pref === 'dark') {
    root.classList.add('dark');
  } else if (pref === 'light') {
    root.classList.remove('dark');
  } else {
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (systemDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }
}

function CircleThemeToggle() {
  const [preference, setPreference] = useState<ThemePreference>(readThemePreference);

  // Sync the preference to the document (an external system).
  useEffect(() => {
    applyTheme(preference);
  }, [preference]);

  function setTheme(pref: ThemePreference) {
    setPreference(pref);
    localStorage.setItem('cg_theme_preference', pref);
  }

  const options: { value: ThemePreference; icon: typeof Sun; label: string }[] = [
    { value: 'light', icon: Sun, label: 'Light' },
    { value: 'dark', icon: Moon, label: 'Dark' },
    { value: 'system', icon: Monitor, label: 'System' },
  ];

  return (
    <div role="group" aria-label="Colour theme" className="flex items-center gap-1 p-1 bg-muted rounded-lg">
      {options.map(({ value, icon: Icon, label }) => (
        <button
          key={value}
          type="button"
          onClick={() => setTheme(value)}
          aria-pressed={preference === value}
          aria-label={`${label} theme`}
          className={cn(
            'flex items-center justify-center gap-1.5 min-h-11 min-w-11 px-2.5 rounded-md text-sm font-medium transition-colors',
            preference === value
              ? 'bg-card text-foreground border border-border'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Icon className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}

/* =============================================================================
   Circle Contact Dashboard — "The Village That Raises A Child"
   ============================================================================= */

interface CircleUserData {
  userId: string;
  contactId: string;
  contactName: string;
  familyFileId: string;
  childIds?: string[];
}

interface ChildWithPermissions {
  child_id: string;
  child_name: string;
  avatar_id?: string;
  permissions: CirclePermission;
}

// Local override stored in localStorage — circle contact's side
interface ChildOverride {
  nickname?: string;
  photoDataUrl?: string;
}

const OVERRIDES_KEY = 'circle_child_overrides';

function getOverrides(): Record<string, ChildOverride> {
  try {
    if (typeof localStorage === 'undefined') return {};
    return JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}');
  } catch { return {}; }
}

function saveOverrides(map: Record<string, ChildOverride>) {
  localStorage.setItem(OVERRIDES_KEY, JSON.stringify(map));
}

// Contact's own profile — stored locally
interface ContactProfile {
  displayName?: string;
  photoDataUrl?: string;
}

const PROFILE_KEY = 'circle_contact_profile';

function getContactProfile(): ContactProfile {
  try {
    if (typeof localStorage === 'undefined') return {};
    return JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}');
  } catch { return {}; }
}

function saveContactProfile(profile: ContactProfile) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

const ENCOURAGING_MESSAGES = [
  "Your voice brings comfort and joy",
  "Every call creates lasting memories",
  "You're helping them feel loved and grounded",
  "Your connection matters more than you know",
  "Being present is the greatest gift",
];

function ChildAvatarFallback({ className }: { className?: string }) {
  return <UserRound className={cn('text-cg-sage', className)} aria-hidden="true" />;
}

export default function CircleContactDashboardPage() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(true);
  const [userData, setUserData] = useState<CircleUserData | null>(null);
  const [children, setChildren] = useState<ChildWithPermissions[]>([]);
  const [selectedChild, setSelectedChild] = useState<ChildWithPermissions | null>(null);
  const [isStartingCall, setIsStartingCall] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  // Recording consent: null = unknown (let the server decide), false = ask first.
  const consentedRef = useRef<boolean | null>(null);
  const pendingCallRef = useRef<(() => void) | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [encouragingMessage] = useState(() =>
    ENCOURAGING_MESSAGES[Math.floor(Math.random() * ENCOURAGING_MESSAGES.length)]
  );

  // Contact editing state (for children). Initialised lazily from
  // localStorage instead of in an effect.
  const [overrides, setOverridesState] = useState<Record<string, ChildOverride>>(getOverrides);
  const [editChild, setEditChild] = useState<ChildWithPermissions | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhoto, setEditPhoto] = useState<string | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Own profile editing state
  const [contactProfile, setContactProfile] = useState<ContactProfile>(getContactProfile);
  const [showProfileEdit, setShowProfileEdit] = useState(false);
  const [profileEditName, setProfileEditName] = useState('');
  const [profileEditPhoto, setProfileEditPhoto] = useState<string | undefined>(undefined);
  const profileFileInputRef = useRef<HTMLInputElement>(null);

  // Parent-chat thread info (for the "Message parent" card badge)
  const [parentThread, setParentThread] = useState<ContactSideThreadInfo | null>(null);
  const [parentThreadUnread, setParentThreadUnread] = useState(0);

  // Load the signed-in contact and their children. All state updates happen
  // after an await so nothing is set synchronously in the effect body.
  useEffect(() => {
    let user: CircleUserData;
    try {
      const token = localStorage.getItem('circle_token');
      const userStr = localStorage.getItem('circle_user');

      if (!token || !userStr) {
        router.push('/my-circle/contact');
        return;
      }

      user = JSON.parse(userStr) as CircleUserData;

      const loginData = localStorage.getItem('circle_login_data');
      if (loginData) {
        const parsed = JSON.parse(loginData);
        if (!parsed.terms_accepted) {
          router.push('/my-circle/contact/terms');
          return;
        }
      }
    } catch (err) {
      console.error('Error loading user data:', err);
      router.push('/my-circle/contact');
      return;
    }

    (async () => {
      try {
        const permissionList = await myCircleAPI.getMyPermissions();
        const childrenData: ChildWithPermissions[] = permissionList.items.map((perm) => ({
          child_id: perm.child_id,
          child_name: perm.child_name || `Child ${perm.child_id.slice(0, 4)}`,
          avatar_id: undefined,
          permissions: perm,
        }));
        setChildren(childrenData);

        // Load parent-thread info for the "Message parent" card. Failures
        // are non-fatal — the card just won't render the badge.
        try {
          const thread = await circleParentMessagesAPI.getThreadAsContact({
            limit: 1,
          });
          setParentThread(thread.info);
          setParentThreadUnread(thread.unread_count);
        } catch {
          setParentThread(null);
        }
      } catch (err) {
        console.error('Error loading permissions:', err);
        setError("We couldn't load the children in your Circle. Check your connection and refresh the page.");
      } finally {
        setUserData(user);
        setIsLoading(false);
      }
    })();
  }, [router]);

  // One-time recording notice: find out up front whether this contact has
  // agreed, so the notice shows before the first call instead of after a 409.
  useEffect(() => {
    if (!userData) return;
    circleConsentAPI
      .getStatus()
      .then((st) => {
        consentedRef.current = st.consented;
      })
      .catch(() => {
        // Unknown: the call endpoints still enforce it (409 consent_required).
      });
  }, [userData]);

  // Poll for incoming calls
  useEffect(() => {
    if (!userData) return;
    let cancelled = false;
    const checkIncomingCalls = async () => {
      try {
        const calls = await myCircleAPI.getIncomingCallsForCircle();
        if (cancelled) return;
        setIncomingCall(calls.items.length > 0 ? calls.items[0] : null);
      } catch (err) {
        console.debug('Incoming call check failed:', err);
      }
    };
    void checkIncomingCalls();
    const interval = setInterval(checkIncomingCalls, 3000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [userData]);

  function handleLogout() {
    localStorage.removeItem('circle_token');
    localStorage.removeItem('circle_user');
    router.push('/my-circle/contact');
  }

  function getDisplayName(child: ChildWithPermissions): string {
    return overrides[child.child_id]?.nickname || child.child_name;
  }

  function getDisplayPhoto(child: ChildWithPermissions): string | undefined {
    return overrides[child.child_id]?.photoDataUrl;
  }

  function isWithinAllowedHours(permission: CirclePermission): boolean {
    if (!permission.allowed_start_time || !permission.allowed_end_time) return true;
    const now = new Date();
    const currentTime = now.getHours() * 60 + now.getMinutes();
    const [startHour, startMin] = permission.allowed_start_time.split(':').map(Number);
    const [endHour, endMin] = permission.allowed_end_time.split(':').map(Number);
    return currentTime >= startHour * 60 + startMin && currentTime <= endHour * 60 + endMin;
  }

  function isAllowedDay(permission: CirclePermission): boolean {
    if (!permission.allowed_days || permission.allowed_days.length === 0) return true;
    return permission.allowed_days.includes(new Date().getDay());
  }

  function canCommunicate(permission: CirclePermission): { allowed: boolean; reason?: string } {
    if (!isAllowedDay(permission)) return { allowed: false, reason: "Not available today. Check \"When can I call?\" for the allowed days." };
    if (!isWithinAllowedHours(permission)) return { allowed: false, reason: "Outside the allowed hours. Check \"When can I call?\" for the times." };
    return { allowed: true };
  }

  async function handleStartCall(child: ChildWithPermissions, type: 'video' | 'voice') {
    const canCall = canCommunicate(child.permissions);
    if (!canCall.allowed) {
      setError(canCall.reason ?? null);
      return;
    }

    if (type === 'video' && !child.permissions.can_video_call) {
      setError("Video calls aren't turned on for you. Ask the parents if you'd like them added.");
      return;
    }

    if (type === 'voice' && !child.permissions.can_voice_call) {
      setError("Voice calls aren't turned on for you. Ask the parents if you'd like them added.");
      return;
    }

    if (!userData?.contactId) {
      setError("We couldn't load your account details. Refresh the page and try again.");
      return;
    }

    if (consentedRef.current === false) {
      askForConsent(() => handleStartCall(child, type));
      return;
    }

    setIsStartingCall(true);
    setError(null);

    try {
      const callType = type === 'video' ? 'video' : 'audio';

      const response = await circleCallsAPI.initiateCall({
        circle_contact_id: userData.contactId,
        child_id: child.child_id,
        call_type: callType,
      }, 'circle');

      localStorage.setItem('circle_call_session', JSON.stringify({
        roomUrl: response.room_url,
        token: response.token,
        sessionId: response.session_id,
        childName: getDisplayName(child),
        childAvatar: child.avatar_id,
        callType: response.call_type,
        status: response.status,
        contactName: userData.contactName,
      }));

      router.push(`/my-circle/contact/circle-call/${response.session_id}`);
    } catch (err: unknown) {
      setIsStartingCall(false);
      if (isConsentRequiredError(err)) {
        askForConsent(() => handleStartCall(child, type));
        return;
      }
      console.error('Error starting call:', err);
      setSelectedChild(null);
      setError("We couldn't start the call. Check your connection and try again.");
    }
  }

  function askForConsent(retry: () => void) {
    consentedRef.current = false;
    pendingCallRef.current = retry;
    setConsentOpen(true);
  }

  function handleConsentAgreed() {
    consentedRef.current = true;
    const retry = pendingCallRef.current;
    pendingCallRef.current = null;
    retry?.();
  }

  function formatTime(timeStr?: string): string {
    if (!timeStr) return '';
    const [hour, minute] = timeStr.split(':').map(Number);
    const period = hour >= 12 ? 'PM' : 'AM';
    return `${hour % 12 || 12}:${minute.toString().padStart(2, '0')} ${period}`;
  }

  function formatDays(days?: number[]): string {
    if (!days || days.length === 0) return 'Any day';
    if (days.length === 7) return 'Every day';
    const dayAbbrev: Record<number, string> = {
      0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat',
    };
    return days.map(d => dayAbbrev[d] || String(d)).join(', ');
  }

  function handleAcceptIncomingCall(joinData: { roomUrl: string; token: string; sessionId: string }) {
    localStorage.setItem('circle_call_session', JSON.stringify({
      roomUrl: joinData.roomUrl,
      token: joinData.token,
      sessionId: joinData.sessionId,
      childName: incomingCall?.child_name || 'Child',
      childAvatar: undefined,
      sessionType: incomingCall?.session_type || 'video_call',
      contactName: userData?.contactName,
      isIncoming: true,
    }));
    setIncomingCall(null);
    router.push(`/my-circle/contact/circle-call/${joinData.sessionId}`);
  }

  // --- Edit handlers ---
  function openEdit(child: ChildWithPermissions) {
    const override = overrides[child.child_id] || {};
    setEditChild(child);
    setEditName(override.nickname || child.child_name);
    setEditPhoto(override.photoDataUrl);
  }

  function saveEdit() {
    if (!editChild) return;
    const updated = {
      ...overrides,
      [editChild.child_id]: {
        nickname: editName.trim() || editChild.child_name,
        photoDataUrl: editPhoto,
      },
    };
    setOverridesState(updated);
    saveOverrides(updated);
    setEditChild(null);
  }

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setEditPhoto(ev.target?.result as string);
    reader.readAsDataURL(file);
  }

  // --- Profile edit handlers ---
  function openProfileEdit() {
    setProfileEditName(contactProfile.displayName || userData?.contactName || '');
    setProfileEditPhoto(contactProfile.photoDataUrl);
    setShowProfileEdit(true);
  }

  function saveProfileEdit() {
    const updated: ContactProfile = {
      displayName: profileEditName.trim() || undefined,
      photoDataUrl: profileEditPhoto,
    };
    setContactProfile(updated);
    saveContactProfile(updated);
    setShowProfileEdit(false);
  }

  function handleProfileImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setProfileEditPhoto(ev.target?.result as string);
    reader.readAsDataURL(file);
  }

  function getContactDisplayName(): string {
    return contactProfile.displayName || userData?.contactName || '';
  }

  // --- Permission count ---
  function getPermissionCount(perms: CirclePermission): number {
    let count = 0;
    if (perms.can_video_call) count++;
    if (perms.can_voice_call) count++;
    if (perms.can_chat) count++;
    if (perms.can_theater) count++;
    return count;
  }

  // --- Loading State ---
  if (isLoading) {
    return (
      <div role="status" className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-5">
          <CommonGroundLogo size={80} />
          <div className="text-center">
            <p className="text-foreground font-semibold text-lg">
              Connecting to your Circle
            </p>
            <p className="text-muted-foreground text-sm mt-1 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              Loading the children in your Circle…
            </p>
          </div>
        </div>
      </div>
    );
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="min-h-screen bg-background">
      {/* Incoming Call Alert */}
      {incomingCall && (
        <IncomingCallAlert
          call={incomingCall}
          userType="circle"
          onAccept={handleAcceptIncomingCall}
          onReject={() => setIncomingCall(null)}
          onDismiss={() => setIncomingCall(null)}
          onConsentRequired={askForConsent}
        />
      )}

      <CircleCallConsentDialog
        open={consentOpen}
        onOpenChange={(o) => {
          setConsentOpen(o);
          if (!o && consentedRef.current !== true) pendingCallRef.current = null;
        }}
        onAgreed={handleConsentAgreed}
      />

      {/* Header */}
      <header className="bg-card border-b border-border sticky top-0 z-40">
        <div className="max-w-4xl mx-auto px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            {/* Logo & Brand */}
            <div className="flex items-center gap-3">
              <CommonGroundLogo size={40} />
              <div>
                <p className="text-lg font-bold text-foreground leading-tight">
                  Common<span className="text-cg-sage">Ground</span>
                </p>
                <p className="text-sm text-cg-slate font-medium">
                  Circle
                </p>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <CircleThemeToggle />
              {/* Profile avatar — tap to edit */}
              <button
                type="button"
                onClick={openProfileEdit}
                className="relative group/profile flex-shrink-0 w-11 h-11 flex items-center justify-center"
                aria-label="Edit your profile"
              >
                <div className="w-9 h-9 rounded-full bg-cg-sage flex items-center justify-center text-white text-sm font-bold overflow-hidden ring-2 ring-transparent group-hover/profile:ring-cg-sage-tint transition-colors">
                  {contactProfile.photoDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local data: URL chosen by the user
                    <img src={contactProfile.photoDataUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <span aria-hidden="true">{getContactDisplayName().charAt(0).toUpperCase()}</span>
                  )}
                </div>
                <div className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-cg-sage flex items-center justify-center border-2 border-card">
                  <Pencil className="w-2.5 h-2.5 text-white" aria-hidden="true" />
                </div>
              </button>
              <button
                type="button"
                onClick={() => router.push('/my-circle/contact/schedule')}
                className="flex items-center gap-1.5 min-h-11 min-w-11 justify-center px-3 text-sm font-medium text-cg-slate hover:text-cg-sage-dark rounded-lg hover:bg-cg-sage-subtle transition-colors"
                aria-label="When can I call?"
              >
                <Calendar className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">When can I call?</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-1.5 min-h-11 min-w-11 justify-center px-3 text-sm font-medium text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 py-8">
        {/* Greeting Card */}
        <div className="mb-8 relative overflow-hidden bg-cg-sage-subtle rounded-2xl p-6 border border-border">
          <div className="relative z-10 flex items-center gap-4">
            {/* Profile photo in greeting */}
            {contactProfile.photoDataUrl && (
              <button
                type="button"
                onClick={openProfileEdit}
                className="flex-shrink-0 group/greet"
                aria-label="Edit your profile photo"
              >
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden ring-2 ring-card group-hover/greet:ring-cg-sage-tint transition-colors">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local data: URL chosen by the user */}
                  <img src={contactProfile.photoDataUrl} alt="" className="w-full h-full object-cover" />
                </div>
              </button>
            )}
            <h1 className="text-2xl sm:text-3xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
              {greeting},
              <span className="block text-cg-sage">{getContactDisplayName()}</span>
            </h1>
          </div>
          {/* Calming nature illustration — same as parent dashboard */}
          <svg className="absolute right-2 bottom-0 w-32 h-32 sm:w-40 sm:h-40 opacity-15" viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d="M160 180c-20-40-60-60-100-50 30-20 70-15 90 10-10-30-40-55-75-55 25-10 55 5 70 35-5-25-20-45-45-55 20 0 40 15 50 40 0-20-10-40-30-50 15 5 30 20 35 40 5-15 0-35-15-45 10 10 20 25 20 45" stroke="var(--cg-sage)" strokeWidth="2" strokeLinecap="round" fill="none"/>
            <path d="M140 190c-10-50-40-80-80-85 20-5 45 10 55 35-5-25-25-45-50-50 15 0 35 15 45 35 0-20-15-35-30-40 15 5 25 20 30 35" stroke="var(--cg-sage)" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity="0.6"/>
            <circle cx="155" cy="65" r="3" fill="var(--cg-sage)" opacity="0.3"/>
            <circle cx="170" cy="85" r="2" fill="var(--cg-sage)" opacity="0.2"/>
            <circle cx="130" cy="100" r="2.5" fill="var(--cg-sage)" opacity="0.25"/>
          </svg>
        </div>

        {/* Error Message */}
        {error && (
          <div role="alert" className="mb-6 bg-cg-error-subtle border border-cg-error/30 rounded-2xl p-4 flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
            <p className="flex-1 text-cg-error-deep font-medium text-sm">{error}</p>
            <button
              type="button"
              onClick={() => setError(null)}
              className="w-11 h-11 flex items-center justify-center rounded-lg text-cg-error-deep hover:bg-card transition-colors"
              aria-label="Dismiss message"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Parent Coordination Channel */}
        {parentThread && (
          <div className="mb-6">
            <button
              type="button"
              onClick={() => router.push('/my-circle/contact/chat')}
              disabled={!parentThread.is_active || !parentThread.is_verified}
              className={cn(
                'w-full bg-card rounded-2xl border border-border p-5 text-left transition-colors',
                'hover:border-cg-sage',
                (!parentThread.is_active || !parentThread.is_verified) &&
                  'opacity-60 cursor-not-allowed hover:border-border'
              )}
            >
              <div className="flex items-center gap-4">
                <MessageCircle className="h-6 w-6 text-cg-sage flex-shrink-0" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-foreground truncate">
                      Message {parentThread.parent_name}
                    </span>
                    {parentThreadUnread > 0 && (
                      <span className="min-w-6 h-6 px-1.5 rounded-full bg-cg-sage text-white text-xs font-semibold flex items-center justify-center">
                        {parentThreadUnread}
                        <span className="sr-only"> unread</span>
                      </span>
                    )}
                  </div>
                  <span className="block text-sm text-muted-foreground mt-0.5">
                    {!parentThread.is_active
                      ? 'This conversation is closed.'
                      : !parentThread.is_verified
                      ? 'Waiting for the parent to verify you.'
                      : 'Plan visits and pickups directly. ARIA monitored.'}
                  </span>
                </div>
                <ChevronRight className="h-5 w-5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
              </div>
            </button>
          </div>
        )}

        {/* Connection Section Header */}
        <div className="mb-5">
          <div className="flex items-center gap-2.5 mb-1.5">
            <HandHeart className="h-5 w-5 text-cg-sage" aria-hidden="true" />
            <h2 className="text-xl font-bold text-foreground">
              Your connections
            </h2>
          </div>
          <p className="text-sm text-muted-foreground ml-[30px]">
            The children you&apos;re approved to connect with
          </p>
        </div>

        {/* Empty State */}
        {children.length === 0 ? (
          <div className="bg-card rounded-2xl border border-border p-10 text-center">
            <Users className="h-10 w-10 text-cg-sage mx-auto mb-5" aria-hidden="true" />
            <h3 className="text-xl font-bold text-foreground mb-2">
              No children in your Circle yet
            </h3>
            <p className="text-muted-foreground max-w-sm mx-auto">
              When a parent adds you to their child&apos;s Circle and approves your access,
              the child shows up here and you can call or message them.
            </p>
          </div>
        ) : (
          /* Children Grid */
          <ul className="grid gap-4 md:grid-cols-2">
            {children.map((child) => {
              const status = canCommunicate(child.permissions);
              const displayName = getDisplayName(child);
              const photoUrl = getDisplayPhoto(child);
              const permCount = getPermissionCount(child.permissions);

              return (
                <li
                  key={child.child_id}
                  className={cn(
                    'group bg-card rounded-2xl border border-border p-5 transition-colors',
                    status.allowed && 'hover:border-cg-sage'
                  )}
                >
                  <div className="flex items-start gap-4">
                    {/* Avatar — tap to edit */}
                    <button
                      type="button"
                      onClick={() => openEdit(child)}
                      className="relative flex-shrink-0 group/avatar"
                      aria-label={`Change name or photo for ${displayName}`}
                    >
                      <div className="w-16 h-16 rounded-2xl bg-cg-sage-subtle flex items-center justify-center overflow-hidden">
                        {photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- local data: URL chosen by the user
                          <img src={photoUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <ChildAvatarFallback className="w-8 h-8" />
                        )}
                      </div>
                      {/* Edit overlay */}
                      <div className="absolute inset-0 rounded-2xl bg-cg-ink/40 opacity-0 group-hover/avatar:opacity-100 group-focus-visible/avatar:opacity-100 flex items-center justify-center transition-opacity">
                        <Pencil className="w-4 h-4 text-white" aria-hidden="true" />
                      </div>
                      {status.allowed && (
                        <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-cg-sage rounded-full border-2 border-card flex items-center justify-center">
                          <div className="w-2 h-2 bg-white rounded-full" />
                        </div>
                      )}
                    </button>

                    {/* Info — opens the connect dialog */}
                    <button
                      type="button"
                      onClick={() => status.allowed && setSelectedChild(child)}
                      disabled={!status.allowed}
                      className={cn(
                        'flex-1 min-w-0 flex items-start gap-2 text-left',
                        !status.allowed && 'cursor-not-allowed'
                      )}
                      aria-label={status.allowed ? `Connect with ${displayName}` : `${displayName}: ${status.reason}`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1.5">
                          <h3 className="text-lg font-bold text-foreground truncate">
                            {displayName}
                          </h3>
                          <span className={cn(
                            'px-2 py-0.5 text-xs font-bold rounded-full',
                            status.allowed
                              ? 'bg-cg-sage-subtle text-cg-sage-deep'
                              : 'bg-muted text-muted-foreground'
                          )}>
                            {status.allowed ? 'Available now' : 'Not available now'}
                          </span>
                        </div>

                        {overrides[child.child_id]?.nickname && (
                          <p className="text-xs text-cg-sage-deep mb-1 flex items-center gap-1">
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                            Custom name
                          </p>
                        )}

                        {/* Permission Icons */}
                        <div className="flex flex-wrap gap-1.5 mb-2.5 items-center">
                          {child.permissions.can_video_call && (
                            <span className="p-1.5 bg-cg-sage-subtle rounded-lg" title="Video calls">
                              <Video className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                              <span className="sr-only">Video calls</span>
                            </span>
                          )}
                          {child.permissions.can_voice_call && (
                            <span className="p-1.5 bg-cg-slate-subtle rounded-lg" title="Voice calls">
                              <Phone className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                              <span className="sr-only">Voice calls</span>
                            </span>
                          )}
                          {child.permissions.can_chat && (
                            <span className="p-1.5 bg-cg-amber-subtle rounded-lg" title="Chat">
                              <MessageCircle className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                              <span className="sr-only">Chat</span>
                            </span>
                          )}
                          {child.permissions.can_theater && (
                            <span className="p-1.5 bg-muted rounded-lg" title="Watch together">
                              <Film className="h-4 w-4 text-foreground" aria-hidden="true" />
                              <span className="sr-only">Watch together</span>
                            </span>
                          )}
                          <span className="text-xs text-muted-foreground ml-1" style={{ fontFamily: 'var(--font-mono)' }}>
                            {permCount} {permCount === 1 ? 'way' : 'ways'} to connect
                          </span>
                        </div>

                        {/* Schedule */}
                        {(child.permissions.allowed_start_time || (child.permissions.allowed_days && child.permissions.allowed_days.length > 0)) && (
                          <div className="space-y-1">
                            {child.permissions.allowed_start_time && (
                              <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                                <Clock className="h-4 w-4" aria-hidden="true" />
                                <span style={{ fontFamily: 'var(--font-mono)' }}>
                                  {formatTime(child.permissions.allowed_start_time)} – {formatTime(child.permissions.allowed_end_time)}
                                </span>
                              </div>
                            )}
                            {child.permissions.allowed_days && child.permissions.allowed_days.length > 0 && (
                              <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                                <Calendar className="h-4 w-4" aria-hidden="true" />
                                <span>{formatDays(child.permissions.allowed_days)}</span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Unavailable Reason */}
                        {!status.allowed && status.reason && (
                          <p className="mt-2 text-sm text-cg-amber font-medium">
                            {status.reason}
                          </p>
                        )}
                      </div>

                      {/* Arrow */}
                      {status.allowed && (
                        <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-cg-sage transition-colors flex-shrink-0 mt-1" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Encouraging Message — moved below connections */}
        <div className="mt-8 mb-8 text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-cg-sage-subtle rounded-full mb-4 border border-border">
            <Star className="h-4 w-4 text-cg-amber" aria-hidden="true" />
            <span className="text-sm font-semibold text-cg-slate-dark">
              You&apos;re part of something special
            </span>
          </div>
          <h2 className="text-2xl md:text-3xl font-bold text-foreground mb-3 tracking-tight">
            Thank you for being here
          </h2>
          <p className="text-muted-foreground max-w-xl mx-auto mb-3 leading-relaxed">
            You&apos;re part of a trusted Circle helping to keep a child grounded in love and connection.
            In times of change, <span className="text-cg-sage font-medium">you are their constant</span>.
          </p>
          <p className="text-sm text-cg-sage italic flex items-center justify-center gap-2">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {encouragingMessage}
          </p>
        </div>

        {/* Trust & Safety Section */}
        <div className="mt-4 mb-8">
          <div className="bg-card rounded-2xl p-6 border border-border">
            <div className="flex items-start gap-4">
              <Shield className="h-6 w-6 text-cg-sage flex-shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1">
                <h2 className="font-bold text-foreground mb-2">
                  A safe space for connection
                </h2>
                <p className="text-sm text-muted-foreground mb-4 leading-relaxed">
                  CommonGround creates a protected environment where children can stay connected
                  with the people who matter most.
                </p>
                <div className="grid sm:grid-cols-3 gap-4">
                  <div className="flex items-start gap-3">
                    <Eye className="h-5 w-5 text-cg-slate flex-shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">Monitored</p>
                      <p className="text-sm text-muted-foreground">
                        Parents are notified of all communications
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Lock className="h-5 w-5 text-cg-amber flex-shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">Approved</p>
                      <p className="text-sm text-muted-foreground">
                        Access controlled by parents
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <CommonGroundLogo size={20} />
                    <div>
                      <p className="text-sm font-semibold text-foreground">Child-first</p>
                      <p className="text-sm text-muted-foreground">
                        Everything revolves around their wellbeing
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="text-center py-6">
          <p className="text-sm text-muted-foreground mb-1.5">
            <span className="text-cg-slate font-semibold">&quot;It takes a village to raise a child&quot;</span>
          </p>
          <p className="text-sm text-muted-foreground">
            Thank you for being part of this child&apos;s village.
            Your love and consistency help them find their <span className="font-semibold text-cg-sage">common ground</span>.
          </p>
        </div>
      </main>

      {/* Call Dialog */}
      <Dialog
        open={selectedChild !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedChild(null);
        }}
      >
        <DialogContent className="max-w-sm">
          {selectedChild && (
            <div className="text-center">
              {/* Avatar */}
              <div className="relative inline-block mb-6">
                <div className="w-28 h-28 rounded-3xl bg-cg-sage-subtle flex items-center justify-center mx-auto overflow-hidden">
                  {getDisplayPhoto(selectedChild) ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local data: URL chosen by the user
                    <img src={getDisplayPhoto(selectedChild)!} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <ChildAvatarFallback className="w-14 h-14" />
                  )}
                </div>
                <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap">
                  <span className="px-3 py-1 text-xs font-bold rounded-full bg-cg-sage-subtle text-cg-sage-deep border border-cg-sage-tint">
                    Available now
                  </span>
                </div>
              </div>

              <DialogHeader className="text-center sm:text-center mb-6">
                <DialogTitle className="text-2xl font-bold text-foreground">
                  {getDisplayName(selectedChild)}
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  Choose how to connect.
                </DialogDescription>
              </DialogHeader>

              {/* Call Options */}
              <div className="grid grid-cols-2 gap-3 mb-5">
                {selectedChild.permissions.can_video_call && (
                  <button
                    type="button"
                    onClick={() => handleStartCall(selectedChild, 'video')}
                    disabled={isStartingCall}
                    className="flex flex-col items-center gap-2.5 p-5 rounded-2xl transition-colors bg-cg-sage-subtle hover:bg-cg-sage-tint border border-cg-sage-tint disabled:opacity-50"
                  >
                    {isStartingCall ? (
                      <Loader2 className="h-10 w-10 text-cg-sage animate-spin" aria-hidden="true" />
                    ) : (
                      <Video className="h-10 w-10 text-cg-sage" aria-hidden="true" />
                    )}
                    <span className="font-bold text-cg-sage-deep text-sm">
                      Start video call
                    </span>
                  </button>
                )}
                {selectedChild.permissions.can_voice_call && (
                  <button
                    type="button"
                    onClick={() => handleStartCall(selectedChild, 'voice')}
                    disabled={isStartingCall}
                    className="flex flex-col items-center gap-2.5 p-5 rounded-2xl transition-colors bg-cg-slate-subtle hover:bg-cg-slate-tint border border-cg-slate-tint disabled:opacity-50"
                  >
                    {isStartingCall ? (
                      <Loader2 className="h-10 w-10 text-cg-slate animate-spin" aria-hidden="true" />
                    ) : (
                      <Phone className="h-10 w-10 text-cg-slate" aria-hidden="true" />
                    )}
                    <span className="font-bold text-cg-slate-dark text-sm">
                      Start voice call
                    </span>
                  </button>
                )}
              </div>

              {/* Chat & Theater Options */}
              {(selectedChild.permissions.can_chat || selectedChild.permissions.can_theater) && (
                <div className="flex justify-center gap-3 mb-5">
                  {selectedChild.permissions.can_chat && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedChild(null);
                        router.push(`/my-circle/contact/chat/${selectedChild.child_id}`);
                      }}
                      className="flex flex-col items-center gap-2 p-4 rounded-2xl transition-colors bg-cg-amber-subtle hover:bg-cg-amber-tint border border-cg-amber-tint"
                    >
                      <MessageCircle className="h-8 w-8 text-cg-amber" aria-hidden="true" />
                      <span className="font-bold text-sm text-cg-amber">Open chat</span>
                    </button>
                  )}
                  {selectedChild.permissions.can_theater && (
                    <button
                      type="button"
                      disabled
                      className="flex flex-col items-center gap-2 p-4 bg-muted rounded-2xl opacity-60 border border-border"
                    >
                      <Film className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
                      <span className="font-bold text-sm text-muted-foreground">Watch together</span>
                      <span className="text-xs text-muted-foreground">Coming soon</span>
                    </button>
                  )}
                </div>
              )}

              {/* Cancel */}
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setSelectedChild(null)}
              >
                Not now
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Contact Dialog */}
      <Dialog
        open={editChild !== null}
        onOpenChange={(open) => {
          if (!open) setEditChild(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {editChild && (
            <>
              <DialogHeader>
                <DialogTitle className="text-xl font-bold text-foreground">
                  Customize {editChild.child_name}
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  Only you can see these changes.
                </DialogDescription>
              </DialogHeader>

              {/* Photo picker */}
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="relative group"
                  aria-label="Choose a photo"
                >
                  <div className="w-24 h-24 rounded-full overflow-hidden bg-cg-sage-subtle flex items-center justify-center">
                    {editPhoto ? (
                      // eslint-disable-next-line @next/next/no-img-element -- local data: URL chosen by the user
                      <img src={editPhoto} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <ChildAvatarFallback className="w-12 h-12" />
                    )}
                  </div>
                  {/* Camera overlay */}
                  <div className="absolute inset-0 rounded-full bg-cg-ink/40 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 flex items-center justify-center transition-opacity">
                    <Camera className="w-8 h-8 text-white" aria-hidden="true" />
                  </div>
                  <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-cg-sage flex items-center justify-center border-2 border-card">
                    <Camera className="w-4 h-4 text-white" aria-hidden="true" />
                  </div>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  tabIndex={-1}
                  aria-label="Choose a photo"
                  onChange={handleImageUpload}
                />
              </div>

              {/* Name input */}
              <div>
                <label htmlFor="circle-child-nickname" className="text-sm font-semibold mb-2 block text-foreground">
                  Nickname
                </label>
                <input
                  id="circle-child-nickname"
                  type="text"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  placeholder={editChild.child_name}
                  className="w-full min-h-11 px-4 py-3 rounded-xl text-base bg-card border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-colors"
                  maxLength={30}
                />
              </div>

              {/* Action buttons */}
              <div className="flex gap-3">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setEditChild(null)}>
                  <X className="w-4 h-4" aria-hidden="true" /> Cancel
                </Button>
                <Button type="button" className="flex-1" onClick={saveEdit}>
                  <Check className="w-4 h-4" aria-hidden="true" /> Save changes
                </Button>
              </div>

              {/* Remove customization */}
              {(overrides[editChild.child_id]?.nickname || overrides[editChild.child_id]?.photoDataUrl) && (
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...overrides };
                    delete updated[editChild.child_id];
                    setOverridesState(updated);
                    saveOverrides(updated);
                    setEditChild(null);
                  }}
                  className="w-full min-h-11 text-sm text-muted-foreground hover:text-cg-error transition-colors"
                >
                  Reset to original name and photo
                </button>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Profile Edit Dialog */}
      <Dialog open={showProfileEdit} onOpenChange={setShowProfileEdit}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              Your profile
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Update your name and photo.
            </DialogDescription>
          </DialogHeader>

          {/* Photo picker */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => profileFileInputRef.current?.click()}
              className="relative group"
              aria-label="Choose a profile photo"
            >
              <div className="w-24 h-24 rounded-full overflow-hidden bg-cg-sage flex items-center justify-center text-white text-4xl font-bold">
                {profileEditPhoto ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local data: URL chosen by the user
                  <img src={profileEditPhoto} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span aria-hidden="true">{(profileEditName || userData?.contactName || '?').charAt(0).toUpperCase()}</span>
                )}
              </div>
              {/* Camera overlay */}
              <div className="absolute inset-0 rounded-full bg-cg-ink/40 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 flex items-center justify-center transition-opacity">
                <Camera className="w-8 h-8 text-white" aria-hidden="true" />
              </div>
              <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-cg-sage flex items-center justify-center border-2 border-card">
                <Camera className="w-4 h-4 text-white" aria-hidden="true" />
              </div>
            </button>
            <input
              ref={profileFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              tabIndex={-1}
              aria-label="Choose a profile photo"
              onChange={handleProfileImageUpload}
            />
          </div>

          {/* Name input */}
          <div>
            <label htmlFor="circle-display-name" className="text-sm font-semibold mb-2 block text-foreground">
              Display name
            </label>
            <input
              id="circle-display-name"
              type="text"
              autoComplete="name"
              value={profileEditName}
              onChange={e => setProfileEditName(e.target.value)}
              placeholder={userData?.contactName || 'Your name'}
              className="w-full min-h-11 px-4 py-3 rounded-xl text-base bg-card border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-colors"
              maxLength={40}
            />
          </div>

          {/* Action buttons */}
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setShowProfileEdit(false)}>
              <X className="w-4 h-4" aria-hidden="true" /> Cancel
            </Button>
            <Button type="button" className="flex-1" onClick={saveProfileEdit}>
              <Check className="w-4 h-4" aria-hidden="true" /> Save profile
            </Button>
          </div>

          {/* Remove customization */}
          {(contactProfile.displayName || contactProfile.photoDataUrl) && (
            <button
              type="button"
              onClick={() => {
                setContactProfile({});
                saveContactProfile({});
                setShowProfileEdit(false);
              }}
              className="w-full min-h-11 text-sm text-muted-foreground hover:text-cg-error transition-colors"
            >
              Reset to original name and photo
            </button>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
