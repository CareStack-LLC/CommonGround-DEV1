/**
 * Sending in chats a child takes part in (My Circle chat and the
 * parent-child inbox).
 *
 * The server decides what is delivered. A send has three outcomes:
 *  - sent:    saved and delivered (201)
 *  - held:    not delivered as written (202). The sender can send ARIA's
 *             rewrite, which needs the signed `rewrite_token` that came with
 *             it, or write a new message, which the server checks again.
 *             There is no "send original" option.
 *  - blocked: refused (422). Nothing was delivered.
 *
 * Nothing here hides or filters content: the API never returns hidden or
 * original text to a child or a contact.
 */

import {
  getAccessToken,
  type CircleMessageData,
  type ParentChildMessage,
} from '@/lib/api';

let apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
if (apiUrl.endsWith('/')) apiUrl = apiUrl.slice(0, -1);
if (!apiUrl.endsWith('/api/v1')) apiUrl += '/api/v1';
const API_URL = apiUrl;

export type ChatRole = 'child' | 'contact' | 'parent';

/**
 * Parents only: the server marks a message that was delivered on the
 * word-pattern check because the AI check was unavailable.
 */
export interface AiReviewMarker {
  unreviewed_by_ai?: boolean;
}

export interface HeldPayload {
  aria_flagged: true;
  aria_mode: 'strict';
  original_message: string;
  suggested_rewrite: string | null;
  rewrite_token: string | null;
  explanation?: string | null;
  categories?: string[];
  severity?: string;
}

export type SafeSendResult<T> =
  | { type: 'sent'; message: T }
  | { type: 'held'; payload: HeldPayload }
  | { type: 'blocked'; message: string };

export interface CircleSendInput {
  child_id: string;
  recipient_id: string;
  recipient_type: string;
  content: string;
  attachment_url?: string;
  attachment_type?: string;
  attachment_name?: string;
  attachment_size?: number;
  /** Only with the unedited rewrite from a held response. */
  aria_rewrite_token?: string;
}

export interface UploadedPicture {
  url: string;
  type: string;
  name: string;
  size: number;
}

/** Calm copy for a child when the server refuses a message. Never blames. */
export const CHILD_BLOCKED_COPY =
  "That message can't be sent. Try different words, or talk to a grown-up you trust.";
export const CHILD_HELD_COPY = "Let's try different words for that one.";
export const HIDDEN_MESSAGE_COPY = 'This message is not shown.';

function tokenFor(role: ChatRole): string | null {
  if (role === 'parent') return getAccessToken();
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(role === 'child' ? 'child_token' : 'circle_token');
}

function requireToken(role: ChatRole): string {
  const token = tokenFor(role);
  if (!token) throw new Error('Please sign in again.');
  return token;
}

function detailText(json: unknown, fallback: string): string {
  const detail = (json as { detail?: unknown } | null)?.detail;
  return typeof detail === 'string' && detail ? detail : fallback;
}

async function postForVerdict<T>(
  path: string,
  role: ChatRole,
  body: unknown,
): Promise<SafeSendResult<T>> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${requireToken(role)}`,
    },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);

  if (response.status === 202 && json?.aria_flagged) {
    return {
      type: 'held',
      payload: {
        aria_flagged: true,
        aria_mode: 'strict',
        original_message: json.original_message ?? '',
        suggested_rewrite: json.suggested_rewrite ?? null,
        rewrite_token: json.rewrite_token ?? null,
        explanation: json.explanation ?? null,
        categories: json.categories ?? [],
        severity: json.severity,
      },
    };
  }
  if (response.status === 422 && json?.code === 'message_blocked') {
    return {
      type: 'blocked',
      message: detailText(json, "This message can't be sent."),
    };
  }
  if (!response.ok) {
    throw new Error(detailText(json, `API error: ${response.status}`));
  }
  return { type: 'sent', message: json as T };
}

const CIRCLE_SEND_PATH: Record<ChatRole, string> = {
  child: '/circle-messages/',
  contact: '/circle-messages/from-contact',
  parent: '/circle-messages/from-parent',
};

/** Send a My Circle message. The server checks it before saving. */
export function sendCircleMessage(
  role: ChatRole,
  data: CircleSendInput,
): Promise<SafeSendResult<CircleMessageData>> {
  return postForVerdict<CircleMessageData>(CIRCLE_SEND_PATH[role], role, data);
}

/** Send a message in the parent-child inbox. Same server check. */
export function sendFamilyMessage(
  role: 'child' | 'parent',
  childId: string,
  content: string,
  rewriteToken?: string,
): Promise<SafeSendResult<ParentChildMessage>> {
  const path =
    role === 'child'
      ? `/family-messaging/threads/${childId}/messages/from-child`
      : `/family-messaging/threads/${childId}/messages`;
  return postForVerdict<ParentChildMessage>(path, role, {
    content,
    ...(rewriteToken ? { aria_rewrite_token: rewriteToken } : {}),
  });
}

/**
 * The token to send with `content`, if `content` is exactly the rewrite the
 * server issued. Edited text goes without a token and is checked afresh.
 */
export function rewriteTokenFor(
  payload: HeldPayload | null,
  content: string,
): string | undefined {
  if (!payload?.rewrite_token || !payload.suggested_rewrite) return undefined;
  return payload.suggested_rewrite.trim() === content.trim()
    ? payload.rewrite_token
    : undefined;
}

const UPLOAD_PATH: Record<ChatRole, string> = {
  child: '/circle-messages/upload-attachment/child',
  contact: '/circle-messages/upload-attachment/contact',
  parent: '/circle-messages/upload-attachment',
};

/**
 * Upload a picture. The server checks it before accepting it; a picture that
 * fails the check, or can't be checked, is refused and the thrown Error
 * carries the server's wording.
 */
export async function uploadCirclePicture(
  role: ChatRole,
  file: File,
  childId?: string,
): Promise<UploadedPicture> {
  const formData = new FormData();
  formData.append('file', file);
  const qs =
    role !== 'child' && childId ? `?child_id=${encodeURIComponent(childId)}` : '';
  const response = await fetch(`${API_URL}${UPLOAD_PATH[role]}${qs}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${requireToken(role)}` },
    body: formData,
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new PictureRefusedError(
      detailText(json, "That picture couldn't be added."),
      response.status,
    );
  }
  return json as UploadedPicture;
}

export class PictureRefusedError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'PictureRefusedError';
    this.status = status;
  }
}
