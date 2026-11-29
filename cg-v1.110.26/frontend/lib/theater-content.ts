/**
 * Theater Mode Content Library
 * Static configuration for available videos and storybooks
 */

export type VideoCategory = 'comedy' | 'adventure' | 'educational' | 'animation' | 'action' | 'commonground_originals' | 'family';
export type BookCategory = 'fiction' | 'educational' | 'fantasy' | 'adventure';

export interface VideoContent {
  id: string;
  title: string;
  url: string;
  thumbnail?: string;
  duration?: string;
  description?: string;
  category: VideoCategory;
  ageRange?: string;
}

export interface StorybookContent {
  id: string;
  title: string;
  url: string;
  cover?: string;
  pages?: number;
  author?: string;
  category: BookCategory;
  ageRange?: string;
}

export interface CategoryMetadata {
  name: string;
  color: string;
  emoji: string;
  description: string;
}

export const videoCategories: Record<VideoCategory, CategoryMetadata> = {
  comedy: {
    name: 'Comedy',
    color: 'red-500',
    emoji: '😂',
    description: 'Funny and entertaining videos'
  },
  adventure: {
    name: 'Adventure',
    color: 'blue-500',
    emoji: '🚀',
    description: 'Exciting journeys and quests'
  },
  educational: {
    name: 'Educational',
    color: 'green-500',
    emoji: '🎓',
    description: 'Learn something new'
  },
  animation: {
    name: 'Animation',
    color: 'cyan-500',
    emoji: '✨',
    description: 'Beautiful animated stories'
  },
  action: {
    name: 'Action',
    color: 'orange-500',
    emoji: '⚡',
    description: 'Fast-paced and exciting'
  },
  commonground_originals: {
    name: 'CommonGround Originals',
    color: 'teal-500',
    emoji: '🌟',
    description: 'Made exclusively for CommonGround families'
  },
  family: {
    name: 'Family',
    color: 'pink-500',
    emoji: '👨‍👩‍👧‍👦',
    description: 'Great for the whole family'
  }
};

export const bookCategories: Record<BookCategory, CategoryMetadata> = {
  fiction: {
    name: 'Stories',
    color: 'cyan-500',
    emoji: '📚',
    description: 'Imaginative tales and stories'
  },
  educational: {
    name: 'Learn',
    color: 'blue-500',
    emoji: '🔬',
    description: 'Educational and informative'
  },
  fantasy: {
    name: 'Fantasy',
    color: 'pink-500',
    emoji: '🦄',
    description: 'Magical worlds and creatures'
  },
  adventure: {
    name: 'Adventure',
    color: 'green-500',
    emoji: '🗺️',
    description: 'Exciting adventures and exploration'
  }
};

/** Neutral placeholders (flat SVG on a warm tile) for missing covers/posters. */
export const BOOK_COVER_PLACEHOLDER = '/kidsComms/placeholders/book.svg';
export const VIDEO_POSTER_PLACEHOLDER = '/kidsComms/placeholders/film.svg';

export interface TheaterContentLibrary {
  videos: VideoContent[];
  storybooks: StorybookContent[];
}

export const theaterContent: TheaterContentLibrary = {
  // Movies are now served from the KidSpace API (streamed via Mux) and loaded
  // directly by the Watch Together library — see content-library.tsx. The old
  // bundled local-clip entries were retired with those files.
  videos: [],
  // The bundled Starfall readers, the Backpack Bears book and their
  // mismatched covers were removed (no licence to redistribute; see
  // docs/content/KIDS_LIBRARY_DRAFT.md). The "Luna and Midnight" and
  // "Soap Boat" entries pointed to PDFs that were never in public/, so they
  // were removed too. The Luna and Midnight cover
  // (/kidsComms/covers/luna-midnight-cover.jpg) is kept; re-add the entry once
  // the PDF and a signed licence from the author are in hand. Library books
  // otherwise come from the KidSpace API.
  storybooks: [],
};

// Theater sync message types
export interface TheaterSyncMessage {
  type: 'theater_control';
  data: {
    action: 'start' | 'stop' | 'play' | 'pause' | 'seek' | 'page' | 'sync_request';
    contentType: 'video' | 'pdf' | 'youtube';
    contentUrl: string;
    contentTitle?: string;
    currentTime?: number;      // For video/youtube (seconds)
    currentPage?: number;      // For PDF
    totalPages?: number;       // For PDF
    isPlaying?: boolean;
    duration?: number;         // Total duration in seconds
    senderId: string;          // Parent's user ID
    senderName?: string;
  };
}

// Helper to create sync messages
export function createTheaterMessage(
  action: TheaterSyncMessage['data']['action'],
  contentType: TheaterSyncMessage['data']['contentType'],
  contentUrl: string,
  senderId: string,
  options?: Partial<TheaterSyncMessage['data']>
): TheaterSyncMessage {
  return {
    type: 'theater_control',
    data: {
      action,
      contentType,
      contentUrl,
      senderId,
      ...options,
    },
  };
}

// Extract YouTube video ID from URL
export function extractYouTubeId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\s?]+)/,
    /youtube\.com\/v\/([^&\s?]+)/,
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }

  return null;
}

// Validate YouTube URL
export function isValidYouTubeUrl(url: string): boolean {
  return extractYouTubeId(url) !== null;
}
