'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { ArrowLeft, Send, Shield, Loader2, Paperclip, X, Image as ImageIcon, FileText, ShieldAlert, CheckCircle2, Hand, MessageCircle } from 'lucide-react';
import { circleMessagesAPI, CircleMessageData } from '@/lib/api';
import { bottomBarRef } from '@/lib/kid-sos-clearance';
import {
  sendCircleMessage,
  uploadCirclePicture,
  rewriteTokenFor,
  PictureRefusedError,
  CHILD_BLOCKED_COPY,
  CHILD_HELD_COPY,
  HIDDEN_MESSAGE_COPY,
  type HeldPayload,
} from '@/lib/circle-chat';
import { ARIARewriteModal, ARIARewritePayload } from '@/components/messages/aria-rewrite-modal';
import { useRealtimeCircleMessages } from '@/hooks/use-realtime-circle-messages';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { KidComsLogo } from '@/components/kidcoms/kidcoms-logo';
import { cn } from '@/lib/utils';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];

export default function ChildChatPage() {
  const router = useRouter();
  const params = useParams();
  const contactId = params.contactId as string;

  const [messages, setMessages] = useState<CircleMessageData[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [contactName, setContactName] = useState('');
  const [childId, setChildId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockStatus, setBlockStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [blockReason, setBlockReason] = useState('');

  async function handleBlockReport() {
    setBlockStatus('sending');
    const token = typeof window !== 'undefined' ? localStorage.getItem('child_token') : null;
    if (!token) {
      setBlockStatus('error');
      return;
    }
    try {
      const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const res = await fetch(`${API_BASE}/api/v1/circle-messages/child/report-contact/${contactId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: blockReason, category: 'safety' }),
      });
      if (res.ok) {
        setBlockStatus('done');
        setTimeout(() => {
          router.push('/my-circle/child/my-circle-page');
        }, 2200);
      } else {
        setBlockStatus('error');
      }
    } catch {
      setBlockStatus('error');
    }
  }

  // ARIA intervention state
  const [ariaIntervention, setAriaIntervention] = useState<HeldPayload | null>(null);
  // Set when the server refuses a message outright. Nothing was sent.
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);
  const [pendingMessageContent, setPendingMessageContent] = useState<string>('');
  const [pendingAttachmentData, setPendingAttachmentData] = useState<{ url: string; type: string; name: string; size: number } | null>(null);

  // Attachment state
  const [pendingAttachment, setPendingAttachment] = useState<File | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // A parent opened here (old link or bookmark): parents and the child talk
  // in the family thread, which this contact chat can't send to.
  useEffect(() => {
    try {
      const contacts = JSON.parse(localStorage.getItem('child_contacts') || '[]') as Array<{
        contact_id: string;
        contact_type: string;
      }>;
      const match = contacts.find((c) => c.contact_id === contactId);
      if (match && match.contact_type !== 'circle') router.replace('/my-circle/child/messages');
    } catch {
      // No stored contacts: the API decides.
    }
  }, [contactId, router]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  // What is shown always comes from the API, which never returns hidden or
  // original text to a child.
  const refreshMessages = useCallback(async () => {
    if (!childId) return;
    try {
      const result = await circleMessagesAPI.getConversationAsChild(childId, contactId);
      setMessages(result.items.reverse());
    } catch (err) {
      console.error('Error refreshing chat:', err);
    }
  }, [childId, contactId]);

  // Realtime updates. The realtime row is only a signal that something
  // arrived; its content is not used.
  useRealtimeCircleMessages({
    childId: childId || null,
    participantId: contactId,
    onNewMessage: (message) => {
      refreshMessages();

      // Mark incoming messages as read
      if (message.sender_id === contactId) {
        circleMessagesAPI.markReadAsChild(message.id).catch(console.error);
      }
    },
  });

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  // Cleanup preview URL on unmount
  useEffect(() => {
    return () => {
      if (attachmentPreview) URL.revokeObjectURL(attachmentPreview);
    };
  }, [attachmentPreview]);

  // isLoading starts true, so loadChat does not need to set it.
  async function loadChat() {
    try {
      // Get child data
      const userStr = localStorage.getItem('child_user');
      if (!userStr) {
        router.push('/my-circle/child');
        return;
      }
      const user = JSON.parse(userStr);
      setChildId(user.childId);

      // Load conversations to find contact name
      try {
        const conversations = await circleMessagesAPI.getConversationsAsChild();
        const conv = conversations.items.find((c) => c.partner_id === contactId);
        if (conv) {
          setContactName(conv.partner_name);
        }
      } catch {
        // Conversations might be empty for first-time chat
      }

      // Load messages
      const result = await circleMessagesAPI.getConversationAsChild(user.childId, contactId);
      setMessages(result.items.reverse());

      // Mark unread as read
      for (const msg of result.items) {
        if (!msg.is_read && msg.sender_id === contactId) {
          circleMessagesAPI.markReadAsChild(msg.id).catch(console.error);
        }
      }
    } catch (err) {
      console.error('Error loading chat:', err);
      setError("We couldn't open this chat just now.");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(loadChat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId]);

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate extension
    const ext = '.' + file.name.split('.').pop()?.toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setError('You can only send pictures (JPG, PNG, GIF or WebP).');
      return;
    }

    // Validate size
    if (file.size > MAX_FILE_SIZE) {
      setError('That picture is too big. Try a smaller one.');
      return;
    }

    // Set preview
    if (attachmentPreview) URL.revokeObjectURL(attachmentPreview);
    const previewUrl = URL.createObjectURL(file);
    setAttachmentPreview(previewUrl);
    setPendingAttachment(file);
    setError(null);

    // Reset file input
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function clearAttachment() {
    if (attachmentPreview) URL.revokeObjectURL(attachmentPreview);
    setAttachmentPreview(null);
    setPendingAttachment(null);
  }

  async function handleSend(overrideContent?: string, rewriteToken?: string) {
    const typed = newMessage.trim();
    const content = overrideContent || typed || (pendingAttachment ? `Sent an image` : '');
    if (!content && !pendingAttachment && !pendingAttachmentData) return;
    if (isSending || !childId) return;

    const currentAttachment = pendingAttachment;
    if (!overrideContent) {
      setNewMessage('');
      clearAttachment();
    }
    setIsSending(true);
    setBlockedNotice(null);

    try {
      let attachmentData = pendingAttachmentData || undefined;

      // Upload the picture first. The server checks it before accepting it.
      if (currentAttachment && !attachmentData) {
        setIsUploading(true);
        try {
          attachmentData = await uploadCirclePicture('child', currentAttachment);
        } catch (err) {
          if (err instanceof PictureRefusedError) {
            setError(
              err.status === 503
                ? "Pictures can't be sent right now. You can still send words."
                : "That picture can't be sent. Try a different one.",
            );
            if (!overrideContent && typed) setNewMessage(typed);
            return;
          }
          throw err;
        } finally {
          setIsUploading(false);
        }
      }

      const result = await sendCircleMessage('child', {
        child_id: childId,
        recipient_id: contactId,
        recipient_type: 'circle_contact',
        content,
        ...(attachmentData && {
          attachment_url: attachmentData.url,
          attachment_type: attachmentData.type,
          attachment_name: attachmentData.name,
          attachment_size: attachmentData.size,
        }),
        ...(rewriteToken && { aria_rewrite_token: rewriteToken }),
      });

      if (result.type === 'blocked') {
        // The server refused it. Nothing was sent.
        setAriaIntervention(null);
        setPendingMessageContent('');
        setPendingAttachmentData(null);
        setBlockedNotice(CHILD_BLOCKED_COPY);
        return;
      }

      if (result.type === 'held') {
        // Not sent as written. Offer the rewrite or a fresh try.
        setAriaIntervention(result.payload);
        setPendingMessageContent(content);
        setPendingAttachmentData(attachmentData || null);
        return;
      }

      // Message sent successfully
      setAriaIntervention(null);
      setPendingMessageContent('');
      setPendingAttachmentData(null);

      setMessages((prev) => {
        if (prev.some((m) => m.id === result.message.id)) return prev;
        return [...prev, result.message];
      });
      scrollToBottom();
    } catch (err) {
      console.error('Error sending message:', err);
      setError("Your message didn't send. Try again in a little while.");

      if (!overrideContent) setNewMessage(content);
    } finally {
      setIsSending(false);
      inputRef.current?.focus();
    }
  }

  /** Handle ARIA modal: use rewritten version */
  function handleAriaUseRewrite(rewrittenContent: string) {
    // ARIA's own wording goes with its signed token. Anything else is
    // checked again by the server.
    const token = rewriteTokenFor(ariaIntervention, rewrittenContent);
    setAriaIntervention(null);
    handleSend(rewrittenContent, token);
  }

  /** Handle ARIA modal: edit first (puts content back in compose box) */
  function handleAriaEditRewrite(startingContent: string) {
    setAriaIntervention(null);
    setNewMessage(startingContent);
    inputRef.current?.focus();
  }

  /** Handle ARIA modal: cancel */
  function handleAriaCancel() {
    setAriaIntervention(null);
    setPendingMessageContent('');
    setPendingAttachmentData(null);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const contactInitial = contactName.trim().charAt(0).toUpperCase();

  return (
    <div className="h-screen flex flex-col bg-kid-cream text-kid-ink">
      {/* Header */}
      <header className="flex items-center gap-3 px-4 py-2 sticky top-0 z-10 bg-kid-cream border-b border-kid-line">
        <button
          onClick={() => router.push('/my-circle/child/my-circle-page')}
          className="kid-target rounded-kid !p-0 flex items-center justify-center bg-kid-card border border-kid-line text-kid-ink hover:bg-kid-wash"
          aria-label="Back"
        >
          <ArrowLeft className="w-7 h-7" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-12 h-12 rounded-full bg-kid-go flex items-center justify-center flex-shrink-0">
            {contactInitial ? (
              <span className="text-xl font-bold text-white" style={{ fontFamily: 'var(--font-kid-heading)' }} aria-hidden="true">
                {contactInitial}
              </span>
            ) : (
              <MessageCircle className="w-6 h-6 text-white" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h1
              className="!text-xl font-bold truncate text-kid-ink"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              {contactName || 'Chat'}
            </h1>
            <div className="flex items-center gap-1 text-base text-kid-go">
              <Shield className="w-4 h-4" aria-hidden="true" />
              <span style={{ fontFamily: 'var(--font-kid-body)' }}>ARIA helps keep this chat safe</span>
            </div>
          </div>
        </div>

        <button
          onClick={() => { setBlockOpen(true); setBlockStatus('idle'); setBlockReason(''); }}
          aria-label="Block and report this person"
          className="shrink-0 kid-target rounded-kid !px-3 flex items-center justify-center gap-1.5 text-base font-bold text-kid-help bg-kid-help-wash hover:bg-kid-card border border-kid-help transition-colors"
        >
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          <span className="hidden sm:inline">Block</span>
        </button>
      </header>

      {blockOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Block ${contactName || 'this person'}`}
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[var(--portal-overlay)]"
          onClick={() => blockStatus === 'idle' && setBlockOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-kid-card rounded-kid shadow-md border border-kid-line w-full max-w-md overflow-hidden"
          >
            <div className="bg-kid-help text-white p-6 relative">
              <button
                onClick={() => setBlockOpen(false)}
                aria-label="Close"
                className="absolute top-3 right-3 rounded-full !p-0 flex items-center justify-center text-white hover:bg-white/15 transition-colors"
              >
                <X className="w-6 h-6" aria-hidden="true" />
              </button>
              <div className="flex items-center gap-3 mb-2 pr-12">
                <ShieldAlert className="w-8 h-8 flex-shrink-0" strokeWidth={2.5} aria-hidden="true" />
                <h2 className="!text-2xl font-bold" style={{ fontFamily: 'var(--font-kid-heading)' }}>
                  Block {contactName || 'this person'}?
                </h2>
              </div>
              <p className="text-white text-base leading-relaxed">
                They won&apos;t be able to message or call you anymore. Your parents
                will know you used this button. That&apos;s OK. You did the right thing.
              </p>
            </div>

            <div className="p-6 space-y-4">
              {blockStatus === 'done' ? (
                <div className="flex flex-col items-center gap-3 py-6" role="status">
                  <CheckCircle2 className="w-14 h-14 text-kid-go" strokeWidth={2} aria-hidden="true" />
                  <p className="font-bold text-xl text-kid-ink text-center">They&apos;re blocked</p>
                  <p className="text-base text-kid-muted text-center">
                    We told your parents. Taking you back to your people…
                  </p>
                </div>
              ) : (
                <>
                  <label className="block">
                    <span className="text-base font-semibold text-kid-ink mb-1.5 block">
                      Want to tell your parents what happened? You don&apos;t have to.
                    </span>
                    <textarea
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                      placeholder="You can leave this empty. Blocking is enough."
                      maxLength={500}
                      rows={3}
                      disabled={blockStatus === 'sending'}
                      className="w-full border border-kid-line bg-kid-card text-kid-ink placeholder:text-kid-muted rounded-2xl p-3 text-base focus:border-kid-help focus:ring-0 outline-none resize-none"
                    />
                  </label>

                  <button
                    onClick={handleBlockReport}
                    disabled={blockStatus === 'sending'}
                    className="kid-target rounded-kid w-full bg-kid-help hover:opacity-90 disabled:opacity-70 text-white text-lg font-bold flex items-center justify-center gap-2 transition-opacity"
                    style={{ fontFamily: 'var(--font-kid-heading)' }}
                  >
                    {blockStatus === 'sending' ? (
                      <>
                        <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
                        Blocking…
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-6 h-6" strokeWidth={2.5} aria-hidden="true" />
                        Block and tell my parents
                      </>
                    )}
                  </button>

                  {blockStatus === 'error' && (
                    <p role="alert" className="text-base text-kid-help text-center font-semibold">
                      That didn&apos;t work. Please go and find a grown-up you trust now.
                    </p>
                  )}

                  <button
                    onClick={() => setBlockOpen(false)}
                    disabled={blockStatus === 'sending'}
                    className="kid-target rounded-kid w-full text-kid-ink bg-kid-card border border-kid-line hover:bg-kid-wash font-semibold text-lg transition-colors"
                  >
                    Not now
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 pb-20">
        {isLoading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="w-10 h-10 animate-spin text-kid-go" aria-label="Loading" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <div className="w-20 h-20 rounded-full flex items-center justify-center mb-4 bg-kid-wash border border-kid-line">
              <Hand className="w-10 h-10 text-kid-warm" aria-hidden="true" />
            </div>
            <p
              className="!text-2xl font-bold mb-1 text-kid-ink"
              style={{ fontFamily: 'var(--font-kid-heading)' }}
            >
              Say hi
            </p>
            <p className="text-lg text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
              Send a message to {contactName || 'your friend'}.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <ChildMessageBubble
              key={msg.id}
              message={msg}
              isMine={msg.sender_id === childId}
            />
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Error banner */}
      {error && (
        <div role="alert" className="px-4 py-3 bg-kid-help-wash border-t border-kid-line text-base text-kid-ink text-center">
          {error}
          <button
            onClick={() => setError(null)}
            className="ml-2 !py-1 !px-3 underline hover:no-underline text-kid-info font-semibold"
          >
            OK
          </button>
        </div>
      )}

      {/* The server refused a message. Calm, no blame. */}
      {blockedNotice && (
        <div role="status" className="px-4 py-3 bg-kid-wash border-t border-kid-line text-lg text-kid-ink flex items-center justify-center gap-2">
          <Shield className="w-6 h-6 text-kid-go flex-shrink-0" aria-hidden="true" />
          <span style={{ fontFamily: 'var(--font-kid-body)' }}>{blockedNotice}</span>
          <button
            onClick={() => setBlockedNotice(null)}
            className="ml-1 !py-1 !px-3 underline hover:no-underline text-kid-info font-semibold"
          >
            OK
          </button>
        </div>
      )}

      {/* ARIA intervention */}
      {ariaIntervention && (
        <div className="px-4 py-3 bg-kid-card border-t border-kid-line">
          <ARIARewriteModal
            payload={{
              aria_flagged: true,
              aria_mode: ariaIntervention.aria_mode,
              original_message: ariaIntervention.original_message,
              suggested_rewrite: ariaIntervention.suggested_rewrite || null,
              explanation: ariaIntervention.explanation || CHILD_HELD_COPY,
              categories: ariaIntervention.categories || [],
              severity: ariaIntervention.severity,
            }}
            onUseRewrite={handleAriaUseRewrite}
            onEditRewrite={handleAriaEditRewrite}
            onCancel={handleAriaCancel}
            isSending={isSending}
            context="child"
          />
        </div>
      )}

      {/* Attachment preview */}
      {attachmentPreview && (
        <div className="px-4 py-3 bg-kid-card border-t border-kid-line">
          <div className="relative inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={attachmentPreview}
              alt="Attachment preview"
              className="h-24 w-24 object-cover rounded-2xl border border-kid-line"
            />
            <button
              onClick={clearAttachment}
              className="absolute -top-3 -right-3 rounded-full !p-0 flex items-center justify-center bg-kid-card border border-kid-line hover:bg-kid-wash transition-colors"
              aria-label="Remove picture"
            >
              <X className="w-5 h-5 text-kid-ink" aria-hidden="true" />
            </button>
          </div>
          <p className="text-base mt-1 text-kid-muted" style={{ fontFamily: 'var(--font-kid-body)' }}>
            {pendingAttachment?.name} ({((pendingAttachment?.size || 0) / 1024).toFixed(0)} KB)
          </p>
        </div>
      )}

      {/* Compose area */}
      <div ref={bottomBarRef} className="px-4 py-3 mb-16 bg-kid-card border-t border-kid-line">
        <div className="flex items-center gap-2 max-w-3xl mx-auto">
          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={handleFileSelect}
            className="hidden"
          />

          {/* Attachment button */}
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isSending}
            className="kid-target rounded-kid !p-0 flex items-center justify-center text-kid-info hover:bg-kid-info-wash transition-colors"
            aria-label="Add a picture"
          >
            <Paperclip className="w-7 h-7" aria-hidden="true" />
          </button>

          <input
            ref={inputRef}
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message..."
            aria-label="Type a message"
            maxLength={2000}
            className="flex-1 min-w-0 px-4 h-16 rounded-kid text-lg bg-kid-cream border border-kid-line text-kid-ink placeholder:text-kid-muted focus:ring-2 focus:ring-kid-go focus:border-kid-go outline-none transition-colors"
            style={{ fontFamily: 'var(--font-kid-body)' }}
            disabled={isSending}
          />
          <button
            onClick={() => handleSend()}
            disabled={(!newMessage.trim() && !pendingAttachment) || isSending}
            className={cn(
              'kid-target rounded-kid !p-0 flex items-center justify-center transition-colors',
              (newMessage.trim() || pendingAttachment)
                ? 'bg-kid-go hover:bg-kid-go-hover text-white'
                : 'bg-kid-wash border border-kid-line text-kid-muted cursor-not-allowed',
            )}
            aria-label="Send message"
          >
            {isSending ? (
              <Loader2 className="w-7 h-7 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-7 h-7" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Bottom nav */}
      <KidBottomNav />
    </div>
  );
}

function ChildMessageBubble({
  message,
  isMine,
}: {
  message: CircleMessageData;
  isMine: boolean;
}) {
  const time = new Date(message.sent_at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (message.is_hidden) {
    return (
      <div className={cn('flex', isMine ? 'justify-end' : 'justify-start')}>
        <div className="max-w-[80%] px-4 py-3 rounded-kid bg-kid-wash border border-kid-line">
          <div className="flex items-center gap-1.5">
            <Shield className="w-5 h-5 text-kid-go flex-shrink-0" aria-hidden="true" />
            <p className="text-base italic text-kid-ink" style={{ fontFamily: 'var(--font-kid-body)' }}>
              {HIDDEN_MESSAGE_COPY}
            </p>
          </div>
          <span className="text-base mt-1 block text-kid-muted">{time}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('flex', isMine ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[80%] px-4 py-3 rounded-kid',
          isMine
            ? 'bg-kid-go text-white rounded-br-md'
            : 'bg-kid-card text-kid-ink border border-kid-line rounded-bl-md',
        )}
      >
        {!isMine && (
          <p
            className="text-base font-bold mb-0.5 text-kid-go"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            {message.sender_name}
          </p>
        )}

        {/* Attachment display */}
        {message.attachment_url && message.attachment_type === 'image' && (
          <div className="mb-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={message.attachment_url}
              alt={message.attachment_name || 'Image'}
              className="rounded-2xl max-w-full max-h-60 object-cover cursor-pointer"
              onClick={() => window.open(message.attachment_url!, '_blank')}
              loading="lazy"
            />
          </div>
        )}

        {message.attachment_url && message.attachment_type !== 'image' && (
          <a
            href={message.attachment_url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'flex items-center gap-2 mb-2 px-3 py-2 rounded-2xl text-base',
              isMine ? 'bg-kid-go-hover text-white' : 'bg-kid-wash text-kid-ink',
            )}
          >
            <FileText className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
            <span className="truncate">{message.attachment_name || 'File'}</span>
          </a>
        )}

        {message.content && (
          <p className="text-lg leading-normal whitespace-pre-wrap break-words" style={{ fontFamily: 'var(--font-kid-body)' }}>
            {message.content}
          </p>
        )}

        <div className="flex items-center justify-end gap-1 mt-1">
          <span
            className={cn(
              'text-base',
              isMine ? 'text-white' : 'text-kid-muted',
            )}
          >
            {time}
          </span>
        </div>
      </div>
    </div>
  );
}
