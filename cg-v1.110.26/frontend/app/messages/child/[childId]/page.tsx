'use client';

/**
 * Parent ↔ Child thread detail page. Wave 1 A1.
 */

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Send, Shield, ShieldX, Sparkles } from 'lucide-react';

import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { useAuth } from '@/lib/auth-context';
import {
  familyMessagingAPI,
  type ParentChildMessage,
} from '@/lib/api';
import { useRealtimeParentChildMessages } from '@/hooks/use-realtime-parent-child-messages';
import { ARIARewriteModal } from '@/components/messages/aria-rewrite-modal';
import {
  sendFamilyMessage,
  rewriteTokenFor,
  type AiReviewMarker,
  type HeldPayload,
} from '@/lib/circle-chat';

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
      <div className={`max-w-[80%] sm:max-w-[70%] ${mine ? 'items-end' : 'items-start'}`}>
        {!mine && (
          <p className="text-sm text-muted-foreground font-medium mb-1 ml-1">
            {message.sender_name}
          </p>
        )}
        <div
          className={`px-4 py-2.5 rounded-2xl ${
            mine
              ? 'bg-[var(--portal-primary)] text-white'
              : 'bg-card text-foreground border border-border'
          }`}
        >
          <span className="sr-only">{mine ? 'You said: ' : `${message.sender_name} said: `}</span>
          {message.aria_hidden ? (
            <div className="space-y-1.5">
              <p className="text-sm italic flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                {message.content}
              </p>
              {message.original_content && (
                <details
                  className={`text-sm pt-1.5 border-t ${
                    mine ? 'border-white/20' : 'border-border'
                  }`}
                >
                  <summary
                    className={`cursor-pointer font-medium min-h-11 flex items-center ${
                      mine ? 'text-white' : 'text-muted-foreground'
                    }`}
                  >
                    View original (only parents see this)
                  </summary>
                  <p
                    className={`mt-1 italic ${
                      mine ? 'text-white' : 'text-muted-foreground'
                    }`}
                  >
                    &ldquo;{message.original_content}&rdquo;
                  </p>
                </details>
              )}
            </div>
          ) : (
            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
              {message.content}
            </p>
          )}
          {message.aria_flagged && (
            <div
              className={`mt-2 pt-2 border-t flex items-center gap-1.5 text-sm ${
                mine
                  ? 'border-white/20 text-white'
                  : 'border-cg-amber-subtle text-cg-amber-dark'
              }`}
            >
              {message.aria_hidden ? (
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="font-semibold">
                {message.aria_hidden
                  ? 'Hidden by ARIA'
                  : 'Reviewed by ARIA'}
                {message.aria_category ? ` · ${message.aria_category}` : ''}
              </span>
            </div>
          )}
        </div>
        {(message as ParentChildMessage & AiReviewMarker).unreviewed_by_ai && (
          <p className={`text-sm text-muted-foreground mt-1 ${mine ? 'text-right mr-1' : 'ml-1'}`}>
            The AI check was unavailable for this message. It passed the word-pattern check only.
          </p>
        )}
        <p
          className={`text-sm text-muted-foreground mt-1 ${
            mine ? 'text-right mr-1' : 'ml-1'
          }`}
        >
          <time dateTime={message.created_at}>{formatTime(message.created_at)}</time>
        </p>
      </div>
    </div>
  );
}

function ThreadDetailContent() {
  const router = useRouter();
  const params = useParams();
  const childId = params?.childId as string;
  const { user } = useAuth();

  const [messages, setMessages] = useState<ParentChildMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  // The server held a message back: reword it, or send ARIA's wording.
  const [held, setHeld] = useState<HeldPayload | null>(null);
  // The server refused a message outright. Nothing was delivered.
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!childId) return;
    let alive = true;
    familyMessagingAPI
      .listMessages(childId, { limit: 100 })
      .then((data) => {
        if (!alive) return;
        setError(null);
        // API returns newest-first; flip for chat UI.
        setMessages([...data.items].reverse());
      })
      .catch(() => {
        if (alive) setError("We couldn't load these messages. Check your connection and try again.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    // Fire-and-forget mark-read on mount.
    familyMessagingAPI.markThreadRead(childId).catch(() => {});
    return () => {
      alive = false;
    };
  }, [childId]);

  // Live updates — new messages from the child appear without a reload.
  useRealtimeParentChildMessages({
    childId: childId || null,
    onNewMessage: (incoming) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === incoming.id)) return prev;
        return [...prev, incoming];
      });
      // If the child just messaged the parent, immediately mark read so the
      // badge on /messages drops to zero.
      if (incoming.sender_type === 'child') {
        familyMessagingAPI.markThreadRead(childId).catch(() => {});
      }
    },
    onMessageUpdated: (updated) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === updated.id ? updated : m)),
      );
    },
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (override?: string, rewriteToken?: string) => {
    const text = (override ?? draft).trim();
    if (!text || sending) return;
    try {
      setSending(true);
      setBlockedNotice(null);
      const result = await sendFamilyMessage('parent', childId, text, rewriteToken);
      if (result.type === 'blocked') {
        // Refused by the server. Nothing was delivered.
        setHeld(null);
        setBlockedNotice(result.message);
        return;
      }
      if (result.type === 'held') {
        setHeld(result.payload);
        return;
      }
      setHeld(null);
      setMessages((prev) =>
        prev.some((m) => m.id === result.message.id) ? prev : [...prev, result.message],
      );
      setDraft('');
    } catch {
      setError("We couldn't send your message. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  const handleUseRewrite = (content: string) => {
    // ARIA's own wording goes with its signed token. Edited wording is
    // checked again by the server.
    const token = rewriteTokenFor(held, content);
    setHeld(null);
    handleSend(content, token);
  };

  const childName =
    messages.find((m) => m.sender_type === 'child')?.sender_name || 'Your child';

  return (
    <div className="h-[100dvh] bg-background flex flex-col overflow-hidden">
      <Navigation />
      <div className="flex-1 flex flex-col max-w-3xl w-full mx-auto overflow-hidden pb-[5rem] lg:pb-0">
        <header className="flex items-center gap-3 p-4 bg-card border-b border-border flex-shrink-0">
          <button
            type="button"
            onClick={() => router.push('/messages/child')}
            className="inline-flex h-11 w-11 items-center justify-center -ml-2 rounded-xl hover:bg-muted transition-colors"
            aria-label="Back to messages with your kids"
          >
            <ArrowLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          </button>
          <div className="flex-1 min-w-0">
            <h1
              className="text-lg font-bold text-foreground truncate"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              {childName}
            </h1>
            <p className="text-sm text-muted-foreground font-medium flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5" aria-hidden="true" /> ARIA checks this chat
            </p>
          </div>
        </header>

        {error && !loading && messages.length > 0 && (
          <div role="alert" className="mx-4 mt-3 p-3 rounded-xl bg-cg-error-subtle border border-cg-error/20 text-sm text-cg-error-dark">
            {error}
          </div>
        )}
        <div
          className="flex-1 overflow-y-auto p-4 space-y-3"
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label={`Messages with ${childName}`}
          aria-busy={loading}
        >
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <div aria-hidden="true" className="w-10 h-10 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin" />
              <span className="sr-only">Loading messages…</span>
            </div>
          ) : error && messages.length === 0 ? (
            <div role="alert" className="p-4 rounded-xl bg-cg-error-subtle border border-cg-error/20 text-sm text-cg-error-dark">
              {error}
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center px-4">
              <div aria-hidden="true" className="w-16 h-16 rounded-full bg-[var(--portal-primary)]/10 flex items-center justify-center mb-4">
                <Shield className="h-8 w-8 text-[var(--portal-primary)]" />
              </div>
              <h2
                className="text-lg font-semibold text-foreground mb-2"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Say hi
              </h2>
              <p className="text-sm text-muted-foreground max-w-md">
                Messages between you and your child show up here. They&apos;ll see yours next time they open KidSpace.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <Bubble
                key={msg.id}
                message={msg}
                mine={msg.sender_type === 'parent' && msg.sender_id === user?.id}
              />
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {blockedNotice && (
          <div role="alert" className="px-4 py-3 bg-cg-error-subtle border-t border-cg-error/30 text-sm text-foreground flex items-start gap-2 flex-shrink-0">
            <ShieldX className="h-5 w-5 text-cg-error flex-shrink-0 mt-0.5" aria-hidden="true" />
            <span className="flex-1">{blockedNotice}</span>
            <button
              type="button"
              onClick={() => setBlockedNotice(null)}
              className="min-h-11 px-2 underline hover:no-underline"
            >
              Dismiss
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
              explanation: held.explanation || 'This message was not delivered as written.',
              categories: held.categories || [],
              severity: held.severity,
            }}
            onUseRewrite={handleUseRewrite}
            onEditRewrite={() => setHeld(null)}
            onCancel={() => setHeld(null)}
            isSending={sending}
            context="parent"
          />
        )}

        <div className="border-t border-border p-3 bg-card flex-shrink-0">
          <div className="flex items-end gap-2">
            <label htmlFor="child-thread-input" className="sr-only">Message {childName}</label>
            <textarea
              id="child-thread-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={`Message ${childName}`}
              rows={1}
              className="flex-1 min-h-11 resize-none rounded-xl border border-border bg-background px-4 py-3 text-base focus:border-[var(--portal-primary)] focus:ring-2 focus:ring-[var(--portal-primary)]/20 focus:outline-none transition-colors max-h-32"
              disabled={sending}
            />
            <button
              onClick={() => handleSend()}
              disabled={!draft.trim() || sending}
              type="button"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--portal-primary)] text-white hover:bg-[var(--portal-primary-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              aria-label="Send message"
            >
              <Send className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ThreadDetailPage() {
  return (
    <ProtectedRoute>
      <ThreadDetailContent />
    </ProtectedRoute>
  );
}
