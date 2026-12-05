/**
 * Watch Together peer message protocol. No app imports, so it can be unit
 * tested on its own (see __tests__/theater-sync.test.ts).
 */

export type PlaybackKind = 'movie' | 'book';

/** A library id as the server issues it. Anything else is never sent on. */
const TITLE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isLibraryTitleId(value: unknown): value is string {
  return typeof value === 'string' && TITLE_ID.test(value);
}

export function isPlaybackKind(value: unknown): value is PlaybackKind {
  return value === 'movie' || value === 'book';
}

// Peers send a library title id, never an address. Each device resolves the id
// with its own sign-in, so the child's limits apply on the child's device
// whatever the other side sends.

export type TheaterAction = 'start' | 'stop' | 'play' | 'pause' | 'seek' | 'page' | 'sync_request';

export interface TheaterMessage {
  type: 'theater_control';
  data: {
    v: 2;
    action: TheaterAction;
    contentKind?: PlaybackKind;
    contentId?: string;
    currentTime?: number;
    currentPage?: number;
    isPlaying?: boolean;
    /** True on the presenter's periodic clock; false/absent on a person's action. */
    tick?: boolean;
    senderId: string;
    senderName?: string;
  };
}

export function theaterMessage(
  action: TheaterAction,
  senderId: string,
  options: Omit<TheaterMessage['data'], 'v' | 'action' | 'senderId'> = {},
): TheaterMessage {
  return { type: 'theater_control', data: { v: 2, action, senderId, ...options } };
}

const ACTIONS: TheaterAction[] = ['start', 'stop', 'play', 'pause', 'seek', 'page', 'sync_request'];

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** A storybook page number: a whole number from 1 up. */
export function isPageNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

/** Keep a page inside the book (1..numPages); only the lower bound while the page count is unknown. */
export function clampPage(page: number, numPages: number): number {
  if (!Number.isFinite(page)) return 1;
  const whole = Math.max(1, Math.round(page));
  if (!(numPages >= 1)) return whole;
  return Math.min(whole, Math.floor(numPages));
}

/**
 * The page to show from a peer's `page` message, or null to ignore it: it
 * must name the storybook open here (a late page for the previous book is
 * stale) and carry a valid page number.
 */
export function pageForCurrentBook(
  message: Pick<TheaterMessage['data'], 'contentKind' | 'contentId' | 'currentPage'>,
  current: { kind: PlaybackKind; id: string } | null,
): number | null {
  if (!current || current.kind !== 'book') return null;
  if (message.contentKind !== 'book' || message.contentId !== current.id) return null;
  return isPageNumber(message.currentPage) ? message.currentPage : null;
}

/**
 * Read a message from a peer. Returns null for anything that is not a
 * well-formed library message; address fields from older clients
 * (`contentUrl`, `contentType`) are dropped, never played.
 */
export function readTheaterMessage(raw: unknown): TheaterMessage['data'] | null {
  const message = raw as { type?: unknown; data?: Record<string, unknown> } | null;
  if (!message || message.type !== 'theater_control' || typeof message.data !== 'object') return null;
  const d = message.data || {};
  if (!ACTIONS.includes(d.action as TheaterAction) || typeof d.senderId !== 'string') return null;
  const action = d.action as TheaterAction;
  const hasTitle = isPlaybackKind(d.contentKind) && isLibraryTitleId(d.contentId);
  // A page turn only means something for a named book.
  if ((action === 'start' || action === 'page') && !hasTitle) return null;
  return {
    v: 2,
    action,
    senderId: d.senderId,
    contentKind: hasTitle ? (d.contentKind as PlaybackKind) : undefined,
    contentId: hasTitle ? (d.contentId as string) : undefined,
    currentTime: finite(d.currentTime),
    currentPage: isPageNumber(d.currentPage) ? d.currentPage : undefined,
    isPlaying: typeof d.isPlaying === 'boolean' ? d.isPlaying : undefined,
    tick: d.tick === true ? true : undefined,
  };
}
