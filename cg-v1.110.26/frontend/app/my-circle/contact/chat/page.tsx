'use client';

/**
 * Circle contact ↔ Parent coordination chat (contact side).
 *
 * The contact auth token identifies the CircleContact and the associated
 * parent server-side — no IDs in the URL.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Send,
  Shield,
  Loader2,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import {
  circleParentMessagesAPI,
  CircleParentMessage,
  ContactSideThreadInfo,
} from '@/lib/api';
import { cn } from '@/lib/utils';

export default function ContactParentChatPage() {
  const router = useRouter();

  const [messages, setMessages] = useState<CircleParentMessage[]>([]);
  const [info, setInfo] = useState<ContactSideThreadInfo | null>(null);
  const [newMessage, setNewMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreadBadge, setUnreadBadge] = useState(0);
  const [isClosed, setIsClosed] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('circle_token')
        : null;
    if (!token) {
      router.push('/my-circle/contact');
      return;
    }
    // isLoading starts true and error starts null; this only runs once on
    // mount, so no synchronous state reset is needed here.
    const loadThread = async () => {
    try {
      const res = await circleParentMessagesAPI.getThreadAsContact({
        limit: 100,
      });
      setMessages([...res.items].reverse());
      setInfo(res.info);
      setUnreadBadge(res.unread_count);
      setIsClosed(!res.info.is_active || !res.info.is_verified);

      if (res.unread_count > 0) {
        try {
          await circleParentMessagesAPI.markThreadReadAsContact();
          setUnreadBadge(0);
        } catch {
          // Non-fatal.
        }
      }
    } catch (e) {
      console.error('Circle thread load failed:', e);
      setError("We couldn't load your messages. Check your connection and refresh the page.");
    } finally {
      setIsLoading(false);
    }
    };
    void loadThread();
  }, [router]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  async function handleSend() {
    const content = newMessage.trim();
    if (!content || isSending) return;

    setIsSending(true);
    setError(null);
    try {
      const saved = await circleParentMessagesAPI.sendAsContact(content);
      setMessages((prev) => [...prev, saved]);
      setNewMessage('');
      inputRef.current?.focus();
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg.toLowerCase().includes('no longer active')) {
        setIsClosed(true);
        setError("This conversation has been closed, so your message wasn't sent.");
      } else {
        // The server explains held messages (e.g. ARIA couldn't check it yet); show that.
      setError(
        msg && !msg.startsWith('API error')
          ? msg
          : "Your message wasn't sent. Check your connection and try again."
      );
      }
    } finally {
      setIsSending(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const parentName = info?.parent_name || 'the parent';
  const parentTitle = info?.parent_name || 'Parent';

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Header */}
      <div className="px-4 py-3 border-b border-border bg-card flex items-center gap-3">
        <button
          type="button"
          onClick={() => router.push('/my-circle/contact/dashboard')}
          className="w-11 h-11 -ml-2 flex items-center justify-center rounded-lg hover:bg-muted"
          aria-label="Back to dashboard"
        >
          <ArrowLeft className="w-5 h-5 text-foreground" aria-hidden="true" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-semibold text-foreground truncate">
            {parentTitle}
          </h1>
          <p className="text-sm text-muted-foreground flex items-center gap-1">
            <Shield className="w-4 h-4" aria-hidden="true" />
            Messages with the parent · ARIA monitored
          </p>
        </div>
        {unreadBadge > 0 && (
          <span className="ml-2 min-w-6 h-6 px-1.5 rounded-full bg-cg-sage text-white text-xs font-semibold flex items-center justify-center">
            {unreadBadge}
            <span className="sr-only"> unread</span>
          </span>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3" aria-live="polite">
        {isLoading ? (
          <div role="status" className="flex items-center justify-center gap-2 h-40 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            <span>Loading messages…</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="text-center text-sm text-muted-foreground mt-16">
            <p className="mb-1 font-medium text-foreground">
              No messages yet
            </p>
            <p>
              Messages between you and {parentName} show up here. Send one below to plan visits, pickups, or check-ins.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <Bubble
              key={msg.id}
              message={msg}
              isMine={msg.sender_type === 'contact'}
            />
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {error && (
        <div role="alert" className="px-4 py-2 bg-cg-error-subtle border-t border-cg-error/30 text-sm text-cg-error flex items-center justify-center gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="min-h-11 px-2 underline">
            Dismiss
          </button>
        </div>
      )}

      {isClosed && (
        <div className="px-4 py-3 bg-muted/70 border-t border-border flex items-center gap-2 text-sm text-muted-foreground">
          <Lock className="w-4 h-4" aria-hidden="true" />
          This conversation is closed. You can still read past messages.
        </div>
      )}

      <div className="px-4 py-3 border-t border-border bg-card">
        <label htmlFor="contact-parent-message" className="block max-w-3xl mx-auto mb-1 text-sm font-medium text-foreground">
          Message {parentName}
        </label>
        <div className="flex items-center gap-2 max-w-3xl mx-auto">
          <input
            id="contact-parent-message"
            ref={inputRef}
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isClosed ? 'Conversation closed' : 'Type a message…'
            }
            maxLength={2000}
            disabled={isSending || isClosed}
            className="flex-1 px-4 py-3 rounded-xl border border-border bg-background text-foreground focus:ring-2 focus:ring-cg-sage focus:border-transparent outline-none transition-colors disabled:opacity-50"
          />
          <button
            type="button"
            onClick={() => handleSend()}
            disabled={!newMessage.trim() || isSending || isClosed}
            className={cn(
              'w-12 h-12 flex items-center justify-center rounded-xl transition-colors',
              newMessage.trim() && !isClosed && !isSending
                ? 'bg-cg-sage text-white hover:bg-cg-sage-dark'
                : 'bg-muted text-muted-foreground cursor-not-allowed'
            )}
            aria-label="Send message"
          >
            {isSending ? (
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function Bubble({
  message,
  isMine,
}: {
  message: CircleParentMessage;
  isMine: boolean;
}) {
  const time = new Date(message.created_at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const isHidden =
    message.aria_flagged &&
    message.original_content !== null &&
    message.original_content !== undefined;

  if (isHidden) {
    return (
      <div className={cn('flex', isMine ? 'justify-end' : 'justify-start')}>
        <div className="max-w-[75%] px-4 py-2.5 rounded-2xl bg-muted border border-border">
          <div className="flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-cg-sage" aria-hidden="true" />
            <p className="text-sm italic text-muted-foreground">
              ARIA filtered this message
            </p>
          </div>
          <span className="text-xs mt-1 block text-muted-foreground">
            {time}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('flex', isMine ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[75%] px-4 py-2.5 rounded-2xl',
          isMine
            ? 'bg-cg-sage text-white'
            : 'bg-muted text-foreground border border-border'
        )}
      >
        {!isMine && (
          <p className="text-sm font-semibold mb-0.5 text-cg-sage">
            {message.sender_name}
          </p>
        )}
        <p className="text-sm leading-relaxed whitespace-pre-wrap">
          {message.content}
        </p>
        <div className="flex items-center justify-end gap-1 mt-1">
          {message.aria_flagged && (
            <>
              <AlertTriangle
                className={cn(
                  'w-3.5 h-3.5',
                  isMine ? 'text-white' : 'text-cg-amber'
                )}
                aria-hidden="true"
              />
              <span className="sr-only">Flagged by ARIA</span>
            </>
          )}
          <span
            className={cn(
              'text-xs',
              isMine ? 'text-white' : 'text-muted-foreground'
            )}
          >
            {time}
          </span>
        </div>
      </div>
    </div>
  );
}
