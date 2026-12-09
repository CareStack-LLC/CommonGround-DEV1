'use client';

/**
 * KidSpace child messages page — persistent parent ↔ child thread.
 * Wave 1 A1. The child has exactly one thread (with their parents on the family file).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Hand, MessageCircle, Send, Shield } from 'lucide-react';

import {
  familyMessagingAPI,
  type ParentChildMessage,
} from '@/lib/api';
import { bottomBarRef } from '@/lib/kid-sos-clearance';
import { useRealtimeParentChildMessages } from '@/hooks/use-realtime-parent-child-messages';
import { ARIARewriteModal } from '@/components/messages/aria-rewrite-modal';
import {
  sendFamilyMessage,
  rewriteTokenFor,
  CHILD_BLOCKED_COPY,
  CHILD_HELD_COPY,
  HIDDEN_MESSAGE_COPY,
  type HeldPayload,
} from '@/lib/circle-chat';
import { hasSession } from '@/lib/participant-session';

interface ChildUserData {
  userId: string;
  childId: string;
  childName: string;
  avatarId?: string;
  familyFileId: string;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function Bubble({
  message,
  mine,
}: {
  message: ParentChildMessage;
  mine: boolean;
}) {
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[85%] ${mine ? 'items-end' : 'items-start'}`}>
        {!mine && (
          <p className="text-base text-kid-ink font-bold mb-1 ml-2">
            {message.sender_name}
          </p>
        )}
        <div
          className={`px-5 py-3 rounded-kid ${
            mine
              ? 'bg-kid-go text-white rounded-br-md'
              : 'bg-kid-card text-kid-ink border border-kid-line rounded-bl-md'
          }`}
        >
          {message.aria_hidden ? (
            // The server never sends the text of a hidden message to a child.
            <p className="text-base italic flex items-center gap-1.5">
              <Shield className="h-5 w-5" aria-hidden="true" />
              {HIDDEN_MESSAGE_COPY}
            </p>
          ) : (
            <p className="text-lg leading-relaxed whitespace-pre-wrap break-words">
              {message.content}
            </p>
          )}
        </div>
        <p
          className={`text-base text-kid-muted mt-1 ${
            mine ? 'text-right mr-2' : 'ml-2'
          }`}
        >
          {formatTime(message.created_at)}
        </p>
      </div>
    </div>
  );
}

export default function KidSpaceMessagesPage() {
  const router = useRouter();
  const [userData, setUserData] = useState<ChildUserData | null>(null);
  const [messages, setMessages] = useState<ParentChildMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  // The server held a message back: reword it, or send ARIA's wording.
  const [held, setHeld] = useState<HeldPayload | null>(null);
  // The server refused a message outright. Nothing was sent.
  const [notice, setNotice] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    // Read the saved session after mount; state is set from the async callback.
    void Promise.resolve().then(() => {
      if (!alive) return;
      const signedIn = hasSession('child');
      const userStr = localStorage.getItem('child_user');
      if (!signedIn || !userStr) {
        router.push('/my-circle/child');
        return;
      }
      try {
        setUserData(JSON.parse(userStr) as ChildUserData);
      } catch {
        router.push('/my-circle/child');
      }
    });
    return () => {
      alive = false;
    };
  }, [router]);

  const loadMessages = useCallback(async (childId: string) => {
    try {
      const data = await familyMessagingAPI.listMessagesAsChild(childId, {
        limit: 100,
      });
      setMessages([...data.items].reverse());
      setError(null);
    } catch {
      setError("We couldn't open your messages just now.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!userData) return;
    const { childId } = userData;
    void Promise.resolve().then(() => loadMessages(childId));
    familyMessagingAPI.markThreadReadAsChild(childId).catch(() => {});
  }, [userData, loadMessages]);

  // Live updates — new messages from a parent appear without refocusing the tab.
  //
  // The kid's Supabase client is anon-only (they auth via the CommonGround
  // JWT, not Supabase Auth), so the RLS SELECT policy on
  // `parent_child_messages` never matches → no postgres_changes payloads
  // reach this hook. We rely instead on the backend's broadcast poke,
  // which is RLS-free and just says "a new message landed — re-fetch".
  useRealtimeParentChildMessages({
    childId: userData?.childId ?? null,
    // Rows from realtime are only a signal. What is shown always comes from
    // the API, which never returns hidden or original text to a child.
    onNewMessage: (incoming) => {
      if (!userData) return;
      loadMessages(userData.childId);
      if (incoming.sender_type === 'parent') {
        familyMessagingAPI
          .markThreadReadAsChild(userData.childId)
          .catch(() => {});
      }
    },
    onMessageUpdated: () => {
      if (userData) loadMessages(userData.childId);
    },
    onBroadcastPoke: () => {
      if (!userData) return;
      // Re-pull through the ARIA-gated API — never take content from the
      // broadcast payload, it only signals "something changed."
      loadMessages(userData.childId);
      familyMessagingAPI
        .markThreadReadAsChild(userData.childId)
        .catch(() => {});
    },
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (override?: string, rewriteToken?: string) => {
    if (!userData) return;
    const text = (override ?? draft).trim();
    if (!text || sending) return;
    try {
      setSending(true);
      setNotice(null);
      const result = await sendFamilyMessage(
        'child',
        userData.childId,
        text,
        rewriteToken,
      );
      if (result.type === 'blocked') {
        setHeld(null);
        setDraft('');
        setNotice(CHILD_BLOCKED_COPY);
        return;
      }
      if (result.type === 'held') {
        setHeld(result.payload);
        return;
      }
      setHeld(null);
      setMessages((prev) => [...prev, result.message]);
      setDraft('');
    } catch {
      setNotice("Your message didn't send. Try again in a little while.");
    } finally {
      setSending(false);
    }
  };

  const handleUseRewrite = (content: string) => {
    // ARIA's own wording goes with its signed token. Anything else is
    // checked again by the server.
    const token = rewriteTokenFor(held, content);
    setHeld(null);
    handleSend(content, token);
  };

  if (!userData) {
    return (
      <div className="min-h-screen bg-kid-cream flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-kid-line border-t-kid-go rounded-full animate-spin" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="h-[100dvh] bg-kid-cream text-kid-ink flex flex-col overflow-hidden">
      <header className="flex items-center gap-3 px-4 py-3 bg-kid-cream border-b border-kid-line flex-shrink-0">
        <button
          onClick={() => router.push('/my-circle/child/dashboard')}
          className="kid-target rounded-kid !p-0 flex items-center justify-center bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
          aria-label="Back"
        >
          <ArrowLeft className="h-7 w-7" aria-hidden="true" />
        </button>
        <div className="flex-1">
          <h1
            className="!text-2xl font-bold text-kid-ink"
            style={{ fontFamily: 'var(--portal-font-heading)' }}
          >
            Messages
          </h1>
          <p className="text-base text-kid-muted flex items-center gap-1.5">
            <MessageCircle className="h-5 w-5 text-kid-go" aria-hidden="true" />
            Chat with your grown-ups
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <div className="w-12 h-12 border-4 border-kid-line border-t-kid-go rounded-full animate-spin" aria-label="Loading" />
          </div>
        ) : error ? (
          <div role="alert" className="p-4 rounded-kid bg-kid-help-wash border border-kid-line text-lg text-kid-ink">
            {error}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-4">
            <div className="w-20 h-20 rounded-full bg-kid-wash border border-kid-line flex items-center justify-center mb-4">
              <Hand className="h-10 w-10 text-kid-warm" aria-hidden="true" />
            </div>
            <h2
              className="!text-2xl font-bold text-kid-ink mb-2"
              style={{ fontFamily: 'var(--portal-font-heading)' }}
            >
              Say hi
            </h2>
            <p className="text-lg text-kid-muted max-w-md">
              Send your grown-ups a message. They&apos;ll see it soon.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <Bubble
              key={msg.id}
              message={msg}
              mine={msg.sender_type === 'child'}
            />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {notice && (
        <div role="status" className="px-4 py-3 bg-kid-wash border-t border-kid-line text-lg text-kid-ink flex items-center justify-center gap-2 flex-shrink-0">
          <Shield className="h-6 w-6 text-kid-go flex-shrink-0" aria-hidden="true" />
          <span>{notice}</span>
          <button
            onClick={() => setNotice(null)}
            className="ml-1 !py-1 !px-3 underline hover:no-underline text-kid-info font-semibold"
          >
            OK
          </button>
        </div>
      )}

      {held && (
        <ARIARewriteModal
          payload={{
            aria_flagged: true,
            aria_mode: 'strict',
            original_message: held.original_message,
            suggested_rewrite: held.suggested_rewrite,
            explanation: held.explanation || CHILD_HELD_COPY,
            categories: [],
            severity: held.severity,
          }}
          onUseRewrite={handleUseRewrite}
          onEditRewrite={() => setHeld(null)}
          onCancel={() => setHeld(null)}
          isSending={sending}
          context="child"
        />
      )}

      <div ref={bottomBarRef} className="border-t border-kid-line p-3 bg-kid-card flex-shrink-0">
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Type a message..."
            aria-label="Type a message"
            rows={1}
            maxLength={2000}
            className="flex-1 resize-none rounded-kid border border-kid-line bg-kid-cream px-4 py-3 text-lg text-kid-ink placeholder:text-kid-muted focus:border-kid-go focus:outline-none max-h-32 min-h-[64px]"
            disabled={sending}
          />
          <button
            onClick={() => handleSend()}
            disabled={!draft.trim() || sending}
            className="kid-target rounded-kid !p-0 flex items-center justify-center bg-kid-go hover:bg-kid-go-hover text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            aria-label="Send message"
          >
            <Send className="h-7 w-7" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
