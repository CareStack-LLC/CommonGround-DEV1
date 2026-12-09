'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Play,
  BookOpen,
  Gamepad2,
  Film,
  Users,
  Wallet,
  ListChecks,
  Gift as GiftIcon,
  Calendar,
  ChevronRight,
  Plus,
  Star,
  Video,
  Phone,
  MessageCircle,
  Check,
  Loader2,
} from 'lucide-react';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { KidSpaceHeader } from '@/components/kidcoms/kidspace-header';
import { KidComsLogo } from '@/components/kidcoms/kidcoms-logo';
import { FeaturedHeroBanner } from '@/components/kidcoms/featured-hero-banner';
import { ARIAHelper } from '@/components/kidcoms/aria-helper';
import { MovieDetailModal } from '@/components/kidcoms/movie-detail-modal';
import { theaterContent, BOOK_COVER_PLACEHOLDER, VIDEO_POSTER_PLACEHOLDER } from '@/lib/theater-content';
import type { VideoContent, StorybookContent, VideoCategory } from '@/lib/theater-content';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
import {
  circleMessagesAPI,
  circleCallsAPI,
  childEventsAPI,
  familyMessagingAPI,
  type CircleConversationData,
  type ChildCallHistoryEntry,
  type ChildEvent,
  type ChildEventCreateRequest,
} from '@/lib/api';
import { getRecentlyWatched, getWatchProgress, type WatchProgress } from '@/lib/watch-progress';
import type { ReadingProgress } from '@/lib/reading-progress';
import { kidspaceFetch } from '@/lib/kidspace-fetch';
import { callWindowsAPI, type ParentCallState } from '@/lib/call-windows';
import { hasSession, signOutParticipant } from '@/lib/participant-session';

/** A movie as the KidSpace API returns it. */
interface ApiMovie {
  id: string;
  title: string;
  video_url?: string | null;
  poster_url?: string | null;
  duration_minutes?: number | null;
  description?: string | null;
  genre_name?: string | null;
  age_min?: number | null;
  age_max?: number | null;
}

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

// Flat fills for contact initials (white text is AA on all three)
const CONTACT_COLORS = ['bg-kid-go', 'bg-kid-info', 'bg-kid-warm'];

const COMING_SOON = [
  { id: 'cs-1', poster: '/kidsComms/posters/4D7C4F13-F90D-4EB2-A9E2-4E5DBFB68CE4.png' },
  { id: 'cs-2', poster: '/kidsComms/posters/91AC0B05-5FE6-436C-A85E-05A48ED20E71.png' },
  { id: 'cs-3', poster: '/kidsComms/posters/C7668A38-5A1C-4D9B-9F83-2366C14A2CD7.png' },
];

type EventIcon = React.ComponentType<{ className?: string; strokeWidth?: number }>;

const EVENT_STYLE: Record<string, { icon: EventIcon; tile: string; ink: string }> = {
  movie_night: { icon: Film, tile: 'bg-kid-info-wash', ink: 'text-kid-info' },
  reading_time: { icon: BookOpen, tile: 'bg-kid-wash', ink: 'text-kid-warm' },
  game_session: { icon: Gamepad2, tile: 'bg-kid-go-wash', ink: 'text-kid-go' },
  family_call: { icon: Phone, tile: 'bg-kid-go-wash', ink: 'text-kid-go' },
  custom: { icon: Calendar, tile: 'bg-kid-info-wash', ink: 'text-kid-info' },
};

function eventStyle(type: string) {
  return EVENT_STYLE[type] || EVENT_STYLE.custom;
}

const EVENT_TYPES = [
  { key: 'movie_night' as const, label: 'Movie Night' },
  { key: 'reading_time' as const, label: 'Reading Time' },
  { key: 'game_session' as const, label: 'Game Time' },
  { key: 'family_call' as const, label: 'Family Call' },
];

function formatRelativeTime(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatEventTime(isoStr: string): { date: string; time: string } {
  const d = new Date(isoStr);
  return {
    date: d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
    time: d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
  };
}

// Child devices are often shared family tablets: sign the child out without
// wiping a parent's or circle contact's saved session on the same browser.
function clearChildSession() {
  // Server clears the HttpOnly session cookie; the marker goes locally.
  void signOutParticipant('child');
  try {
    ['child_user', 'child_contacts', 'child_call_session'].forEach((k) => localStorage.removeItem(k));
  } catch {
    // storage unavailable (private mode) — nothing to clear
  }
}

// Parents' first names from the child's contact list (no assumed Mom/Dad).
function parentName(kind: 'parent_a' | 'parent_b'): string {
  try {
    const raw = localStorage.getItem('child_contacts');
    const contacts = raw ? (JSON.parse(raw) as Array<{ contact_type?: string; display_name?: string }>) : [];
    const match = contacts.find((c) => c.contact_type === kind);
    if (match?.display_name) return match.display_name;
  } catch {
    // fall through to the neutral label
  }
  return kind === 'parent_a' ? 'First parent' : 'Second parent';
}

export default function ChildDashboardPage() {
  const router = useRouter();
  const [userData, setUserData] = useState<ChildUserData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [recentVideos, setRecentVideos] = useState<WatchProgress[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgress | null>>({});
  const [bookProgressMap, setBookProgressMap] = useState<Record<string, ReadingProgress | null>>({});
  const [recentMessages, setRecentMessages] = useState<CircleConversationData[]>([]);
  // Parent ↔ child inbox summary (for the "Messages from your grown-ups" card)
  const [parentInboxUnread, setParentInboxUnread] = useState<number>(0);
  const [parentInboxLastSender, setParentInboxLastSender] = useState<string | null>(null);
  const [parentInboxLastPreview, setParentInboxLastPreview] = useState<string | null>(null);

  // Real API data
  const [recentCalls, setRecentCalls] = useState<ChildCallHistoryEntry[]>([]);
  const [callsLoading, setCallsLoading] = useState(true);
  const [callTimes, setCallTimes] = useState<ParentCallState[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<ChildEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);

  // API-only content (no hardcoded fallback)
  const [apiVideos, setApiVideos] = useState<VideoContent[]>([]);
  const [apiComingSoon, setApiComingSoon] = useState<{id: string; poster: string}[]>([]);
  const [featuredAuthor, setFeaturedAuthor] = useState<{name: string; bio: string; photo_url: string; books?: unknown[]} | null>(null);

  // Fetch from KidSpace API
  useEffect(() => {
    const fetchApiContent = async () => {
      try {
        const res = await kidspaceFetch(`${API_BASE}/api/v1/kidspace/movies?limit=20`);
        if (res.ok) {
          const data = await res.json();
          const items = data.movies || data || [];
          const mapped: VideoContent[] = items.map((m: ApiMovie) => ({
            id: m.id,
            title: m.title,
            url: m.video_url || '',
            thumbnail: m.poster_url || '',
            duration: m.duration_minutes ? `${m.duration_minutes} min` : undefined,
            description: m.description || '',
            category: (m.genre_name || 'comedy').toLowerCase() as VideoCategory,
            ageRange: m.age_min && m.age_max ? `${m.age_min}-${m.age_max}` : '3-12',
          }));
          setApiVideos(mapped);
          const comingSoonFromApi = mapped
            .filter(m => m.thumbnail)
            .slice(0, 5)
            .map(m => ({ id: m.id, poster: m.thumbnail! }));
          setApiComingSoon(comingSoonFromApi);
        }
      } catch {
        // API unavailable
      }
      // Fetch featured author
      try {
        const authRes = await kidspaceFetch(`${API_BASE}/api/v1/kidspace/authors/featured`);
        if (authRes.ok) {
          const author = await authRes.json();
          if (author?.name) setFeaturedAuthor(author);
        }
      } catch {
        // No featured author
      }
    };
    fetchApiContent();
  }, []);

  // Add event modal
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [eventStep, setEventStep] = useState<'type' | 'details'>('type');
  const [newEventType, setNewEventType] = useState<ChildEventCreateRequest['event_type']>('custom');
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDate, setNewEventDate] = useState('');
  const [newEventTime, setNewEventTime] = useState('');
  const [newEventParents, setNewEventParents] = useState<'both' | 'parent_a' | 'parent_b' | 'none'>('both');
  const [isCreatingEvent, setIsCreatingEvent] = useState(false);
  const [eventCreated, setEventCreated] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);

  useEffect(() => {
    validateAndLoadUser();
  }, []);

  // Refresh the parent↔child unread count when the window regains focus
  // (e.g. returning from /my-circle/child/messages after reading).
  useEffect(() => {
    function onFocus() {
      if (userData?.childId) {
        loadParentInbox(userData.childId);
      }
    }
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [userData?.childId]);

  async function validateAndLoadUser() {
    try {
      const signedIn = hasSession('child');
      const userStr = localStorage.getItem('child_user');

      if (!signedIn || !userStr) {
        router.push('/my-circle/child');
        return;
      }

      const user = JSON.parse(userStr) as ChildUserData;
      if (!user.familyFileId) {
        clearChildSession();
        router.push('/my-circle/child');
        return;
      }

      setUserData(user);

      setRecentVideos(getRecentlyWatched());

      const vMap: Record<string, WatchProgress | null> = {};
      apiVideos.forEach(v => { vMap[v.id] = getWatchProgress(v.id); });
      setProgressMap(vMap);

      const bMap: Record<string, ReadingProgress | null> = {};
      // Reading progress tracked by localStorage — works with any book IDs
      setBookProgressMap(bMap);

      setIsLoading(false);

      // Load real data in parallel (non-blocking)
      loadRecentMessages();
      loadRecentCalls();
      loadUpcomingEvents();
      loadParentInbox(user.childId);
    } catch (error) {
      console.error('Failed to load user:', error);
      if (typeof localStorage !== 'undefined') clearChildSession();
      router.push('/my-circle/child');
    }
  }

  async function loadRecentMessages() {
    try {
      const convos = await circleMessagesAPI.getConversationsAsChild();
      setRecentMessages(convos.items.slice(0, 3));
    } catch (err) {
      console.error('Failed to load messages:', err);
    }
  }

  async function loadParentInbox(childId: string) {
    try {
      // Fetch most recent messages in the parent↔child thread.
      const data = await familyMessagingAPI.listMessagesAsChild(childId, { limit: 10 });
      setParentInboxUnread(data.unread_count || 0);
      // The list returns newest-first; find the most recent message from a parent.
      const lastFromParent = data.items.find((m) => m.sender_type === 'parent');
      if (lastFromParent) {
        setParentInboxLastSender(lastFromParent.sender_name);
        // Do NOT surface flagged/hidden content — show a neutral placeholder instead.
        if (lastFromParent.aria_hidden) {
          setParentInboxLastPreview('A message is being reviewed.');
        } else {
          const preview = lastFromParent.content || '';
          setParentInboxLastPreview(
            preview.length > 70 ? preview.slice(0, 69).trimEnd() + '…' : preview,
          );
        }
      }
    } catch (err) {
      console.error('Failed to load parent inbox:', err);
    }
  }

  async function loadRecentCalls() {
    try {
      const calls = await circleCallsAPI.getChildCallHistory(5, 0);
      setRecentCalls(calls);
    } catch (err) {
      console.error('Failed to load call history:', err);
    } finally {
      setCallsLoading(false);
    }
    // Call times the parents agreed (the server enforces them when a call starts).
    try {
      const st = await callWindowsAPI.childStatus();
      setCallTimes(st.parents);
    } catch {
      setCallTimes([]);
    }
  }

  async function loadUpcomingEvents() {
    try {
      const events = await childEventsAPI.getUpcoming(10);
      setUpcomingEvents(events);
    } catch (err) {
      console.error('Failed to load events:', err);
    } finally {
      setEventsLoading(false);
    }
  }

  function openAddEventWithType(type: ChildEventCreateRequest['event_type'], label: string) {
    setNewEventType(type);
    setNewEventTitle(label);
    setNewEventDate('');
    setNewEventTime('');
    setNewEventParents('both');
    setEventStep('details');
    setEventCreated(false);
    setEventError(null);
  }

  async function handleCreateEvent() {
    if (!newEventTitle || !newEventDate || !newEventTime) return;

    setIsCreatingEvent(true);
    setEventError(null);
    try {
      const startTime = new Date(`${newEventDate}T${newEventTime}`);
      const endTime = new Date(startTime.getTime() + 60 * 60 * 1000); // 1 hour default

      await childEventsAPI.create({
        title: newEventTitle,
        start_time: startTime.toISOString(),
        end_time: endTime.toISOString(),
        event_type: newEventType,
        invite_parents: newEventParents,
      });

      setEventCreated(true);
      // Reload events
      loadUpcomingEvents();

      // Auto-close after showing success
      setTimeout(() => {
        setShowAddEvent(false);
        setEventStep('type');
        setEventCreated(false);
      }, 1500);
    } catch (err) {
      console.error('Failed to create event:', err);
      setEventError("We couldn't add that plan. Try again, or ask a grown-up for help.");
    } finally {
      setIsCreatingEvent(false);
    }
  }

  // Combined "Pick Back Up" — Video + Books progress (real data only, no mock fallback)
  const pickBackUp = [
    ...recentVideos.filter(v => v.progress > 0 && v.progress < 90).map(wp => ({
      type: 'video' as const,
      id: wp.videoId,
      item: apiVideos.find(v => v.id === wp.videoId)!,
      progress: wp.progress,
      lastAction: wp.lastWatched ? new Date(wp.lastWatched).getTime() : 0,
    })),
    // Book progress — currently empty until API books are loaded with progress tracking

  ].filter(e => e.item).sort((a, b) => b.lastAction - a.lastAction);

  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [selectedMovie, setSelectedMovie] = useState<VideoContent | null>(null);
  useEffect(() => {
    if (apiVideos.length === 0) return;
    const interval = setInterval(() => {
      setFeaturedIndex(i => (i + 1) % apiVideos.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [apiVideos.length]);

  const featuredVideo = apiVideos.length > 0 ? apiVideos[featuredIndex % apiVideos.length] : null;

  const userInitial = userData?.childName?.charAt(0).toUpperCase() || 'K';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning,' : hour < 17 ? 'Good afternoon,' : 'Good evening,';

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-kid-cream">
        <div className="text-center space-y-4">
          <KidComsLogo showText={false} size="lg" variant="light" className="mx-auto" />
          <p className="text-lg text-kid-muted" role="status" style={{ fontFamily: 'var(--portal-font-body)' }}>Getting things ready…</p>
        </div>
      </div>
    );
  }

  const sectionTitle = 'text-2xl font-bold text-kid-ink';
  const seeAll =
    'kid-target flex items-center gap-1 px-3 rounded-kid text-base font-bold text-kid-info hover:text-kid-ink';

  return (
    <div className="min-h-screen pb-28 bg-kid-cream">
      {/* Header — branded KidSpace logo */}
      <KidSpaceHeader title="KidSpace" showBranding userInitial={userInitial} sticky={false} />

      <main className="space-y-8 pt-4 pb-6">
        {/* Greeting */}
        <div className="px-4">
          <div className="relative overflow-hidden rounded-kid p-6 bg-kid-wash border border-kid-line">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-kid-go flex items-center justify-center flex-shrink-0" aria-hidden="true">
                <span className="text-white font-bold text-2xl" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                  {userInitial}
                </span>
              </div>
              <div>
                <p className="text-2xl font-semibold leading-tight text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                  {greeting}
                </p>
                <p className="text-3xl font-bold text-kid-go" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                  {userData?.childName || 'friend'}
                </p>
              </div>
            </div>
            {/* Decoration only */}
            <svg aria-hidden="true" className="absolute right-3 bottom-2 w-24 h-24" viewBox="0 0 120 120" fill="none">
              <circle cx="88" cy="30" r="10" fill="var(--kid-deco)" opacity="0.55" />
              <circle cx="60" cy="78" r="7" fill="var(--kid-deco)" opacity="0.35" />
              <circle cx="100" cy="88" r="5" fill="var(--kid-go)" opacity="0.25" />
            </svg>
          </div>
        </div>

        {/* Parent↔Child Messages + Calendar tiles */}
        <section className="px-4 grid gap-3 sm:grid-cols-2">
          <button
            onClick={() => router.push('/my-circle/child/messages')}
            className="kid-target w-full rounded-kid p-5 text-left bg-kid-warm hover:bg-kid-warm-hover transition-colors"
            aria-label={
              parentInboxUnread > 0
                ? `Messages from your grown-ups, ${parentInboxUnread} new`
                : 'Messages from your grown-ups'
            }
          >
            <div className="flex items-center gap-4">
              <div className="relative w-16 h-16 rounded-kid bg-kid-card flex items-center justify-center flex-shrink-0">
                <MessageCircle className="w-9 h-9 text-kid-warm" strokeWidth={2} aria-hidden="true" />
                {parentInboxUnread > 0 && (
                  <span
                    className="absolute -top-2 -right-2 min-w-[28px] h-7 px-1.5 rounded-full bg-kid-go text-white text-base font-bold flex items-center justify-center border-2 border-white"
                    aria-hidden="true"
                  >
                    {parentInboxUnread > 99 ? '99+' : parentInboxUnread}
                  </span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-bold text-white leading-tight" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                  {parentInboxLastSender ? `Messages from ${parentInboxLastSender}` : 'Messages from your grown-ups'}
                </h2>
                <p className="text-base text-white font-medium mt-1 truncate" style={{ fontFamily: 'var(--portal-font-body)' }}>
                  {parentInboxUnread > 0
                    ? `${parentInboxUnread} new message${parentInboxUnread === 1 ? '' : 's'}. Tap to read.`
                    : parentInboxLastPreview || 'Say hi to your grown-ups'}
                </p>
              </div>
              <ChevronRight className="w-7 h-7 text-white flex-shrink-0" strokeWidth={2.5} aria-hidden="true" />
            </div>
          </button>

          {/* My Calendar — events grown-ups added and events the child made.
              Data source: GET /events/child/upcoming (see calendar/page.tsx). */}
          <button
            onClick={() => router.push('/my-circle/child/calendar')}
            className="kid-target w-full rounded-kid p-5 text-left bg-kid-info hover:bg-kid-go transition-colors"
            aria-label="My calendar"
          >
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-kid bg-kid-card flex items-center justify-center flex-shrink-0">
                <Calendar className="w-9 h-9 text-kid-info" strokeWidth={2} aria-hidden="true" />
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-bold text-white leading-tight" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                  My Calendar
                </h2>
                <p className="text-base text-white font-medium mt-1 truncate" style={{ fontFamily: 'var(--portal-font-body)' }}>
                  See what&apos;s coming up this week
                </p>
              </div>
              <ChevronRight className="w-7 h-7 text-white flex-shrink-0" strokeWidth={2.5} aria-hidden="true" />
            </div>
          </button>
        </section>

        {/* Featured Hero Banner */}
        {featuredVideo ? (
          <div className="px-4">
            <FeaturedHeroBanner
              content={{
                id: featuredVideo.id,
                title: featuredVideo.title,
                cover: featuredVideo.thumbnail,
                description: featuredVideo.description,
                duration: featuredVideo.duration ? parseInt(featuredVideo.duration) : undefined,
                type: 'video',
                category: featuredVideo.category,
                rating: 4.5,
                ratingCount: 2400,
              }}
              badge="Featured"
              onPlay={() => router.push(`/my-circle/child/movies/${featuredVideo.id}`)}
              onMoreInfo={() => setSelectedMovie(featuredVideo)}
              onFavorite={() => { }}
              isFavorite={false}
            />
          </div>
        ) : (
          <div className="px-4">
            <div className="rounded-kid bg-kid-wash border border-kid-line p-8 text-center">
              <Film className="w-10 h-10 mx-auto mb-2 text-kid-info" aria-hidden="true" />
              <p className="text-lg text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>New movies are on the way.</p>
            </div>
          </div>
        )}

        {/* Pick Back Up — real progress only */}
        {pickBackUp.length > 0 && (
          <section className="px-4">
            <h2 className={`${sectionTitle} mb-3`} style={{ fontFamily: 'var(--portal-font-heading)' }}>
              Keep going
            </h2>
            <div className="overflow-x-auto scrollbar-hide -mx-4 px-4">
              <div className="flex gap-4 min-w-max pb-2">
                {pickBackUp.map((entry) => {
                  const progressPct = Math.round(entry.progress);
                  const isVideo = entry.type === 'video';
                  const item = entry.item;

                  return (
                    <button
                      key={`${entry.type}-${entry.id}`}
                      onClick={() => router.push(isVideo ? `/my-circle/child/movies/${entry.id}` : `/my-circle/child/library/${entry.id}`)}
                      className="relative flex-shrink-0 w-[300px] rounded-kid overflow-hidden bg-kid-card border border-kid-line hover:bg-kid-wash transition-colors"
                      style={{ padding: 0 }}
                    >
                      <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
                        <img
                          src={(isVideo ? item.thumbnail : (item as { cover?: string }).cover) || (isVideo ? VIDEO_POSTER_PLACEHOLDER : BOOK_COVER_PLACEHOLDER)}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 flex items-center justify-center">
                          <div className="w-16 h-16 rounded-full bg-kid-card flex items-center justify-center">
                            {isVideo
                              ? <Play className="w-8 h-8 text-kid-go ml-1" fill="currentColor" aria-hidden="true" />
                              : <BookOpen className="w-8 h-8 text-kid-warm" aria-hidden="true" />}
                          </div>
                        </div>
                      </div>
                      <div className="h-2 bg-kid-wash" aria-hidden="true">
                        <div
                          className={`h-full ${isVideo ? 'bg-kid-go' : 'bg-kid-warm'} rounded-r-full`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div className="px-4 py-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0 text-left">
                          <h3 className="font-bold text-lg leading-tight line-clamp-1 text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                            {item.title}
                          </h3>
                          <span className="text-base text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                            {isVideo ? 'Movie' : 'Book'}
                          </span>
                        </div>
                        <span className={`${isVideo ? 'text-kid-go' : 'text-kid-warm'} text-base font-bold flex-shrink-0`} style={{ fontFamily: 'var(--portal-font-body)' }}>
                          {progressPct}%
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* Things to do — flat tiles */}
        <section className="px-4">
          <h2 className={`${sectionTitle} mb-4`} style={{ fontFamily: 'var(--portal-font-heading)' }}>
            What do you want to do?
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Movies', icon: Film, tile: 'bg-kid-info-wash', ink: 'text-kid-info', href: '/my-circle/child/movies' },
              { label: 'Books', icon: BookOpen, tile: 'bg-kid-wash', ink: 'text-kid-warm', href: '/my-circle/child/library' },
              { label: 'Games', icon: Gamepad2, tile: 'bg-kid-go-wash', ink: 'text-kid-go', href: '/my-circle/child/arcade' },
              { label: 'Wallet', icon: Wallet, tile: 'bg-kid-go-wash', ink: 'text-kid-go', href: '/my-circle/child/wallet' },
              { label: 'Chores', icon: ListChecks, tile: 'bg-kid-info-wash', ink: 'text-kid-info', href: '/my-circle/child/chores' },
              { label: 'Rewards', icon: GiftIcon, tile: 'bg-kid-wash', ink: 'text-kid-warm', href: '/my-circle/child/rewards' },
              { label: 'My Circle', icon: Users, tile: 'bg-kid-go-wash', ink: 'text-kid-go', href: '/my-circle/child/my-circle-page' },
            ].map(({ label, icon: Icon, tile, ink, href }) => (
              <button
                key={label}
                onClick={() => router.push(href)}
                className={`kid-target h-32 rounded-kid border border-kid-line ${tile} hover:border-kid-go transition-colors`}
              >
                <div className="h-full flex flex-col items-center justify-center gap-2">
                  <Icon className={`w-11 h-11 ${ink}`} strokeWidth={1.8} aria-hidden="true" />
                  <span className="text-lg font-bold text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>{label}</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Recent Calls — Real API data */}
        <section className="px-4">
          <h2 className={`${sectionTitle} mb-4`} style={{ fontFamily: 'var(--portal-font-heading)' }}>
            Recent calls
          </h2>
          {/* Call times with each parent (calm wording; the server decides) */}
          {callTimes.some((p) => !p.can_call_now) && (
            <ul className="mb-3 space-y-2" aria-label="Call times">
              {callTimes.map((p) => (
                <li
                  key={p.parent_id}
                  className="flex items-center gap-3 rounded-kid bg-kid-card border border-kid-line px-4 py-3"
                >
                  <Phone className={`w-5 h-5 ${p.can_call_now ? 'text-kid-go' : 'text-kid-muted'}`} aria-hidden="true" />
                  <p className="text-base text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>
                    {p.can_call_now
                      ? `You can call ${p.first_name} now.`
                      : `It's not call time with ${p.first_name} right now.${
                          p.next_window_label ? ` Next call time: ${p.next_window_label}` : ''
                        }`}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <div className="rounded-kid overflow-hidden bg-kid-card border border-kid-line divide-y divide-kid-line">
            {callsLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-kid-muted" aria-label="Loading calls" />
              </div>
            ) : recentCalls.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
                <Phone className="w-9 h-9 mb-2 text-kid-go" aria-hidden="true" />
                <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                  No calls yet. You can call someone from your circle.
                </p>
              </div>
            ) : (
              recentCalls.map((call) => {
                const colorIdx = call.contact_name.charCodeAt(0) % CONTACT_COLORS.length;
                const initial = call.contact_name.charAt(0).toUpperCase();
                const isVideo = call.call_type === 'video';
                const timeStr = call.initiated_at ? formatRelativeTime(call.initiated_at) : '';

                return (
                  <div key={call.id} className="flex items-center gap-4 p-4">
                    <div className={`w-14 h-14 rounded-full ${CONTACT_COLORS[colorIdx]} flex items-center justify-center flex-shrink-0`} aria-hidden="true">
                      <span className="text-white font-bold text-xl" style={{ fontFamily: 'var(--portal-font-heading)' }}>{initial}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-lg text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>{call.contact_name}</h3>
                      <p className="text-base flex flex-wrap items-center gap-1.5 text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                        {isVideo ? <Video className="w-4 h-4" aria-hidden="true" /> : <Phone className="w-4 h-4" aria-hidden="true" />}
                        {isVideo ? 'Video call' : 'Voice call'}
                        {timeStr && <> · {timeStr}</>}
                        {call.status === 'missed' && <span className="text-kid-warm font-semibold ml-1">Missed</span>}
                      </p>
                    </div>
                    <button aria-label={`Call ${call.contact_name}`}
                      onClick={() => router.push(`/my-circle/child/my-circle-page`)}
                      className="kid-target rounded-full flex items-center justify-center bg-kid-go text-white hover:bg-kid-go-hover transition-colors"
                      style={{ padding: 0 }}
                    >
                      {isVideo ? <Video className="w-6 h-6" aria-hidden="true" /> : <Phone className="w-6 h-6" aria-hidden="true" />}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Recent Messages */}
        <section className="px-4">
          <div className="flex items-center justify-between mb-4">
            <h2 className={sectionTitle} style={{ fontFamily: 'var(--portal-font-heading)' }}>
              Recent messages
            </h2>
            <button onClick={() => router.push('/my-circle/child/my-circle-page')} className={seeAll} style={{ fontFamily: 'var(--portal-font-body)' }}>
              See all <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <div className="rounded-kid overflow-hidden bg-kid-card border border-kid-line divide-y divide-kid-line">
            {recentMessages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
                <MessageCircle className="w-9 h-9 mb-2 text-kid-info" aria-hidden="true" />
                <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                  No messages yet. Say hi to someone in your circle.
                </p>
              </div>
            ) : (
              recentMessages.map((conv) => {
                const colorIdx = conv.partner_name.charCodeAt(0) % CONTACT_COLORS.length;
                const initial = conv.partner_name.charAt(0).toUpperCase();
                const hasUnread = conv.unread_count > 0;
                const timeStr = conv.last_message_at ? formatRelativeTime(conv.last_message_at) : '';

                return (
                  <button
                    key={conv.partner_id}
                    onClick={() => router.push(`/my-circle/child/chat/${conv.partner_id}`)}
                    className="w-full flex items-center gap-4 p-4 text-left hover:bg-kid-wash transition-colors"
                    style={{ minHeight: 64 }}
                  >
                    <div className={`relative w-14 h-14 rounded-full ${CONTACT_COLORS[colorIdx]} flex items-center justify-center flex-shrink-0`} aria-hidden="true">
                      <span className="text-white font-bold text-xl" style={{ fontFamily: 'var(--portal-font-heading)' }}>{initial}</span>
                      {hasUnread && (
                        <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-kid-go rounded-full border-2 border-white" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className={`text-lg ${hasUnread ? 'font-bold' : 'font-semibold'} text-kid-ink`} style={{ fontFamily: 'var(--portal-font-heading)' }}>
                        {conv.partner_name}
                        {hasUnread && <span className="sr-only"> (new message)</span>}
                      </h3>
                      <p className={`text-base truncate ${hasUnread ? 'text-kid-ink' : 'text-kid-muted'}`} style={{ fontFamily: 'var(--portal-font-body)' }}>
                        {conv.last_message || 'Say hi'}
                      </p>
                    </div>
                    <span className="text-base flex-shrink-0 text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                      {timeStr}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Upcoming Events — Real API data */}
        <section className="px-4">
          <h2 className={`${sectionTitle} mb-3`} style={{ fontFamily: 'var(--portal-font-heading)' }}>
            Coming up
          </h2>
          <div className="space-y-3">
            {eventsLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-kid-muted" aria-label="Loading events" />
              </div>
            ) : upcomingEvents.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-6 px-4 text-center rounded-kid bg-kid-card border border-kid-line">
                <Calendar className="w-9 h-9 mb-2 text-kid-info" aria-hidden="true" />
                <p className="text-base text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                  Nothing planned yet. You can add something below.
                </p>
              </div>
            ) : (
              upcomingEvents.map(event => {
                const { date, time } = formatEventTime(event.start_time);
                const { icon: EvIcon, tile, ink } = eventStyle(event.event_type);
                return (
                  <div key={event.id} className="flex items-center gap-4 rounded-kid p-4 bg-kid-card border border-kid-line">
                    <div className={`w-14 h-14 rounded-kid ${tile} flex items-center justify-center flex-shrink-0`} aria-hidden="true">
                      <EvIcon className={`w-7 h-7 ${ink}`} strokeWidth={2} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-lg text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                        {event.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2 mt-0.5">
                        <span className="text-base text-kid-muted" style={{ fontFamily: 'var(--portal-font-body)' }}>
                          {date} · {time}
                        </span>
                        {event.created_by_child && (
                          <span className="text-base font-semibold text-kid-go">You made this</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <button
              onClick={() => { setShowAddEvent(true); setEventStep('type'); setEventCreated(false); }}
              className="kid-target w-full flex items-center justify-center gap-2 rounded-kid border-2 border-dashed border-kid-line text-lg font-bold text-kid-go hover:border-kid-go transition-colors"
              style={{ fontFamily: 'var(--portal-font-body)' }}
            >
              <Plus className="w-6 h-6" aria-hidden="true" /> Add something
            </button>
          </div>
        </section>

        {/* Coming Soon — only show if there are movies with posters */}
        {apiComingSoon.length > 0 && <section>
          <div className="px-4 flex items-center justify-between mb-3">
            <h2 className={sectionTitle} style={{ fontFamily: 'var(--portal-font-heading)' }}>
              Coming soon
            </h2>
            <button onClick={() => router.push('/my-circle/child/movies')} className={seeAll} style={{ fontFamily: 'var(--portal-font-body)' }}>
              See all <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <div className="overflow-x-auto scrollbar-hide px-4">
            <div className="flex gap-4 min-w-max pb-2">
              {apiComingSoon.map(item => (
                <div key={item.id} className="relative flex-shrink-0 w-72 rounded-kid overflow-hidden bg-kid-card border border-kid-line">
                  <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
                    <img src={item.poster} alt="Coming soon" className="absolute inset-0 w-full h-full object-cover" />
                    <div className="absolute top-3 left-3">
                      <span className="px-3 py-1 rounded-full bg-kid-info text-white text-base font-bold">
                        Coming soon
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>}

        {/* Featured Author — from superadmin API */}
        {featuredAuthor && (
          <section className="px-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className={sectionTitle} style={{ fontFamily: 'var(--portal-font-heading)' }}>
                Meet the author
              </h2>
              <button onClick={() => router.push('/my-circle/child/library')} className={seeAll} style={{ fontFamily: 'var(--portal-font-body)' }}>
                Books <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="rounded-kid p-5 bg-kid-wash border border-kid-line">
              <div className="flex items-start gap-4">
                {featuredAuthor.photo_url ? (
                  <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-kid-card flex-shrink-0">
                    <img src={featuredAuthor.photo_url} alt={featuredAuthor.name} className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className="w-16 h-16 rounded-full bg-kid-warm flex items-center justify-center flex-shrink-0" aria-hidden="true">
                    <span className="text-white text-2xl font-bold">{featuredAuthor.name[0]}</span>
                  </div>
                )}
                <div>
                  <p className="font-bold text-xl text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>{featuredAuthor.name}</p>
                  <div className="flex items-center gap-1 mt-0.5" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map(i => <Star key={i} className="w-4 h-4 fill-kid-deco text-kid-deco" />)}
                  </div>
                  {featuredAuthor.bio && (
                    <p className="text-base mt-2 leading-relaxed text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>
                      {featuredAuthor.bio}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Spacer before nav */}
        <div className="pb-8" />
      </main>

      <KidBottomNav />

      {/* Movie Detail Modal */}
      <MovieDetailModal
        video={selectedMovie}
        onClose={() => setSelectedMovie(null)}
        onWatchNow={(v) => router.push(`/my-circle/child/movies/${v.id}`)}
        progress={selectedMovie ? progressMap[selectedMovie.id] : null}
        rating={4.5}
      />

      {/* ARIA Greeting */}
      <ARIAHelper
        message={`Hi ${userData?.childName || 'there'}. What would you like to do today?`}
        mood="waving"
        position="bottom-right"
        autoDismiss
        dismissDelay={5000}
      />

      {/* Add Event sheet */}
      {showAddEvent && (
        <div
          className="fixed inset-0 z-50 flex items-end"
          style={{ background: 'var(--portal-overlay)' }}
          onClick={() => setShowAddEvent(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add something to your calendar"
            className="w-full rounded-t-kid p-6 max-h-[85vh] overflow-y-auto bg-kid-card border-t border-kid-line shadow-lg"
            onClick={e => e.stopPropagation()}
          >
            <div className="w-12 h-1.5 rounded-full mx-auto mb-6 bg-kid-line" aria-hidden="true" />

            {eventCreated ? (
              <div className="text-center py-8" role="status">
                <div className="w-16 h-16 rounded-full bg-kid-go-wash flex items-center justify-center mx-auto mb-4">
                  <Check className="w-9 h-9 text-kid-go" aria-hidden="true" />
                </div>
                <h3 className="text-2xl font-bold text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                  It&apos;s on your calendar
                </h3>
                <p className="text-lg text-kid-muted mt-1" style={{ fontFamily: 'var(--portal-font-body)' }}>
                  We added it for you.
                </p>
              </div>
            ) : eventStep === 'type' ? (
              <>
                <h3 className="text-2xl font-bold mb-4 text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                  What are you planning?
                </h3>
                <div className="space-y-3">
                  {EVENT_TYPES.map(type => {
                    const { icon: TypeIcon, tile, ink } = eventStyle(type.key);
                    return (
                      <button
                        key={type.key}
                        onClick={() => openAddEventWithType(type.key, type.label)}
                        className={`kid-target w-full flex items-center gap-4 p-4 rounded-kid border border-kid-line ${tile} hover:border-kid-go transition-colors`}
                      >
                        <TypeIcon className={`w-8 h-8 ${ink}`} strokeWidth={2} aria-hidden="true" />
                        <span className="text-lg text-kid-ink font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>{type.label}</span>
                      </button>
                    );
                  })}
                  <button
                    onClick={() => openAddEventWithType('custom', '')}
                    className="kid-target w-full flex items-center gap-4 p-4 rounded-kid bg-kid-card border border-kid-line hover:border-kid-go transition-colors"
                  >
                    <Calendar className="w-8 h-8 text-kid-info" strokeWidth={2} aria-hidden="true" />
                    <span className="text-lg text-kid-ink font-bold" style={{ fontFamily: 'var(--portal-font-heading)' }}>Something else</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-3 mb-6">
                  <button
                    aria-label="Back"
                    onClick={() => setEventStep('type')}
                    className="kid-target rounded-full flex items-center justify-center text-kid-ink hover:bg-kid-wash transition-colors"
                    style={{ padding: 0 }}
                  >
                    <ChevronRight className="w-7 h-7 rotate-180" aria-hidden="true" />
                  </button>
                  <h3 className="text-2xl font-bold text-kid-ink" style={{ fontFamily: 'var(--portal-font-heading)' }}>
                    Tell us more
                  </h3>
                </div>

                <div className="space-y-5">
                  <div>
                    <label htmlFor="kid-event-name" className="text-lg font-semibold mb-1.5 block text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>What is it called?</label>
                    <input
                      id="kid-event-name"
                      type="text"
                      value={newEventTitle}
                      onChange={e => setNewEventTitle(e.target.value)}
                      placeholder="Pizza night"
                      className="w-full min-h-[56px] rounded-kid px-4 text-lg bg-kid-card border-2 border-kid-line text-kid-ink placeholder:text-kid-muted focus:outline-none focus:border-kid-go"
                      style={{ fontFamily: 'var(--portal-font-body)' }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="kid-event-date" className="text-lg font-semibold mb-1.5 block text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>Day</label>
                      <input
                        id="kid-event-date"
                        type="date"
                        value={newEventDate}
                        onChange={e => setNewEventDate(e.target.value)}
                        className="w-full min-h-[56px] rounded-kid px-4 text-lg bg-kid-card border-2 border-kid-line text-kid-ink focus:outline-none focus:border-kid-go"
                        style={{ fontFamily: 'var(--portal-font-body)' }}
                      />
                    </div>
                    <div>
                      <label htmlFor="kid-event-time" className="text-lg font-semibold mb-1.5 block text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>Time</label>
                      <input
                        id="kid-event-time"
                        type="time"
                        value={newEventTime}
                        onChange={e => setNewEventTime(e.target.value)}
                        className="w-full min-h-[56px] rounded-kid px-4 text-lg bg-kid-card border-2 border-kid-line text-kid-ink focus:outline-none focus:border-kid-go"
                        style={{ fontFamily: 'var(--portal-font-body)' }}
                      />
                    </div>
                  </div>
                  <fieldset>
                    <legend className="text-lg font-semibold mb-1.5 block text-kid-ink" style={{ fontFamily: 'var(--portal-font-body)' }}>Who is coming?</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { value: 'both' as const, label: 'Both grown-ups' },
                        { value: 'parent_a' as const, label: `${parentName('parent_a')} only` },
                        { value: 'parent_b' as const, label: `${parentName('parent_b')} only` },
                        { value: 'none' as const, label: 'Just me' },
                      ].map(opt => {
                        const on = newEventParents === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setNewEventParents(opt.value)}
                            className={`rounded-kid text-base font-semibold border-2 transition-colors ${
                              on ? 'bg-kid-go border-kid-go text-white' : 'bg-kid-card border-kid-line text-kid-ink hover:border-kid-go'
                            }`}
                            style={{ fontFamily: 'var(--portal-font-body)' }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <button
                    onClick={handleCreateEvent}
                    disabled={!newEventTitle || !newEventDate || !newEventTime || isCreatingEvent}
                    className="kid-target w-full rounded-kid bg-kid-go hover:bg-kid-go-hover text-white text-xl font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ fontFamily: 'var(--portal-font-heading)' }}
                  >
                    {isCreatingEvent ? (
                      <Loader2 className="w-6 h-6 animate-spin mx-auto" aria-label="Saving" />
                    ) : (
                      'Add it'
                    )}
                  </button>
                  {eventError && (
                    <p role="alert" className="text-center text-lg font-semibold text-kid-ink">
                      {eventError}
                    </p>
                  )}
                </div>
              </>
            )}

            {!eventCreated && (
              <button
                onClick={() => setShowAddEvent(false)}
                className="kid-target w-full mt-4 rounded-kid text-lg font-semibold text-kid-muted hover:text-kid-ink transition-colors"
                style={{ fontFamily: 'var(--portal-font-body)' }}
              >
                Not now
              </button>
            )}
          </div>
        </div>
      )}

      <style>{`
        .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
        .scrollbar-hide::-webkit-scrollbar { display: none; }
      `}</style>
    </div>
  );
}
