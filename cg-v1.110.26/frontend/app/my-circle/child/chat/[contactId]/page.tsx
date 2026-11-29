'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { ArrowLeft, Send, Shield, Loader2, AlertTriangle, Paperclip, X, Image as ImageIcon, FileText, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { circleMessagesAPI, CircleMessageData, CircleARIAInterventionPayload } from '@/lib/api';
import { ARIARewriteModal, ARIARewritePayload } from '@/components/messages/aria-rewrite-modal';
import { useRealtimeCircleMessages } from '@/hooks/use-realtime-circle-messages';
import { KidBottomNav } from '@/components/kidcoms/kid-bottom-nav';
import { KidSpaceThemeToggle } from '@/components/kidcoms/kidspace-theme-toggle';
import { KidComsLogo } from '@/components/kidcoms/kidcoms-logo';
import { useKidSpaceTheme } from '@/components/kidcoms/kidspace-theme-provider';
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
  const [ariaIntervention, setAriaIntervention] = useState<CircleARIAInterventionPayload | null>(null);
  const [pendingMessageContent, setPendingMessageContent] = useState<string>('');
  const [pendingAttachmentData, setPendingAttachmentData] = useState<{ url: string; type: string; name: string; size: number } | null>(null);

  // Attachment state
  const [pendingAttachment, setPendingAttachment] = useState<File | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  // Realtime updates
  useRealtimeCircleMessages({
    childId: childId || null,
    participantId: contactId,
    onNewMessage: (message) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });
      scrollToBottom();

      // Mark incoming messages as read
      if (message.sender_id === contactId) {
        circleMessagesAPI.markReadAsChild(message.id).catch(console.error);
      }
    },
  });

  useEffect(() => {
    loadChat();
  }, [contactId]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  // Cleanup preview URL on unmount
  useEffect(() => {
    return () => {
      if (attachmentPreview) URL.revokeObjectURL(attachmentPreview);
    };
  }, [attachmentPreview]);

  async function loadChat() {
    try {
      setIsLoading(true);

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
      setError('Failed to load messages');
    } finally {
      setIsLoading(false);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate extension
    const ext = '.' + file.name.split('.').pop()?.toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setError(`File type not allowed. Accepted: ${ALLOWED_EXTENSIONS.join(', ')}`);
      return;
    }

    // Validate size
    if (file.size > MAX_FILE_SIZE) {
      setError('File too large. Maximum size is 10 MB.');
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

  async function handleSend(overrideContent?: string, ariaAccepted?: boolean, interventionAction?: string) {
    const content = overrideContent || newMessage.trim() || (pendingAttachment ? `Sent an image` : '');
    if (!content && !pendingAttachment && !pendingAttachmentData) return;
    if (isSending || !childId) return;

    const currentAttachment = pendingAttachment;
    if (!overrideContent) {
      setNewMessage('');
      clearAttachment();
    }
    setIsSending(true);

    try {
      let attachmentData = pendingAttachmentData || undefined;

      // Upload attachment first if present (and not already uploaded)
      if (currentAttachment && !attachmentData) {
        setIsUploading(true);
        try {
          attachmentData = await circleMessagesAPI.uploadAttachmentAsChild(currentAttachment);
        } finally {
          setIsUploading(false);
        }
      }

      const result = await circleMessagesAPI.sendAsChild({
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
        ...(ariaAccepted !== undefined && { aria_accepted_rewrite: ariaAccepted }),
        ...(interventionAction && { intervention_action: interventionAction }),
      });

      if (result.type === 'intervention') {
        // ARIA flagged — show intervention modal
        setAriaIntervention(result.payload);
        setPendingMessageContent(content);
        setPendingAttachmentData(attachmentData || null);
        setIsSending(false);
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
      setError('Failed to send message');
      if (!overrideContent) setNewMessage(content);
    } finally {
      setIsSending(false);
      inputRef.current?.focus();
    }
  }

  /** Handle ARIA modal: use rewritten version */
  function handleAriaUseRewrite(rewrittenContent: string) {
    setAriaIntervention(null);
    handleSend(rewrittenContent, true, 'accepted');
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

  return (
    <div className="h-screen flex flex-col" style={{ background: 'var(--portal-background)' }}>
      {/* Header */}
      <header className="flex items-center gap-3 px-4 py-3 backdrop-blur-sm sticky top-0 z-10" style={{ background: 'var(--portal-surface-elevated)', borderBottom: '1px solid var(--portal-border)' }}>
        <button
          onClick={() => router.push('/my-circle/child/my-circle-page')}
          className="p-2 rounded-xl transition-colors"
          style={{ color: 'var(--portal-text-heading)' }}
          aria-label="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-purple-400 to-pink-400 flex items-center justify-center shadow-sm">
            <span className="text-lg">💜</span>
          </div>
          <div className="min-w-0">
            <h1
              className="font-bold truncate"
              style={{ fontFamily: 'Space Grotesk, sans-serif', color: 'var(--portal-text-heading)' }}
            >
              {contactName || 'Chat'}
            </h1>
            <div className="flex items-center gap-1 text-xs" style={{ color: 'var(--portal-muted)' }}>
              <Shield className="w-3 h-3 text-teal-400" />
              <span style={{ fontFamily: 'Inter, sans-serif' }}>Protected by ARIA</span>
            </div>
          </div>
        </div>

        <button
          onClick={() => { setBlockOpen(true); setBlockStatus('idle'); setBlockReason(''); }}
          aria-label="Block and report this person"
          className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border-2 border-rose-200 transition"
        >
          <ShieldAlert className="w-4 h-4" />
          <span className="hidden sm:inline">Block</span>
        </button>
      </header>

      {blockOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={() => blockStatus === 'idle' && setBlockOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="bg-gradient-to-br from-rose-500 to-rose-600 text-white p-6 relative">
              <button
                onClick={() => setBlockOpen(false)}
                aria-label="Close"
                className="absolute top-4 right-4 p-1.5 rounded-full bg-white/20 hover:bg-white/30 transition"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-3 mb-2">
                <ShieldAlert className="w-7 h-7" strokeWidth={2.5} />
                <h2 className="text-2xl font-bold" style={{ fontFamily: 'DM Serif Display, Georgia, serif' }}>
                  Block {contactName || 'this person'}?
                </h2>
              </div>
              <p className="text-rose-50 text-sm leading-relaxed">
                They won't be able to message or call you anymore. Both of your parents
                will see that you used this button.
              </p>
            </div>

            <div className="p-6 space-y-4">
              {blockStatus === 'done' ? (
                <div className="flex flex-col items-center gap-3 py-6">
                  <CheckCircle2 className="w-14 h-14 text-emerald-500" strokeWidth={2} />
                  <p className="font-bold text-lg text-slate-900 text-center">Blocked</p>
                  <p className="text-sm text-slate-600 text-center">
                    Your parents have been told. Taking you back to your contacts…
                  </p>
                </div>
              ) : (
                <>
                  <label className="block">
                    <span className="text-sm font-semibold text-slate-700 mb-1.5 block">
                      Want to tell your parents what happened? (optional)
                    </span>
                    <textarea
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                      placeholder="You don't have to explain — blocking is enough."
                      maxLength={500}
                      rows={3}
                      disabled={blockStatus === 'sending'}
                      className="w-full border-2 border-slate-200 rounded-xl p-3 text-sm focus:border-rose-400 focus:ring-0 outline-none resize-none"
                    />
                  </label>

                  <button
                    onClick={handleBlockReport}
                    disabled={blockStatus === 'sending'}
                    className="w-full bg-rose-500 hover:bg-rose-600 disabled:opacity-70 text-white font-bold py-4 rounded-2xl shadow-lg flex items-center justify-center gap-2 transition"
                    style={{ fontFamily: 'DM Serif Display, Georgia, serif' }}
                  >
                    {blockStatus === 'sending' ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        Blocking…
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-5 h-5" strokeWidth={2.5} />
                        Block and tell my parents
                      </>
                    )}
                  </button>

                  {blockStatus === 'error' && (
                    <p className="text-sm text-rose-600 text-center font-medium">
                      Something went wrong. Please find a grown-up right now.
                    </p>
                  )}

                  <button
                    onClick={() => setBlockOpen(false)}
                    disabled={blockStatus === 'sending'}
                    className="w-full text-slate-600 hover:text-slate-900 font-semibold py-2 text-sm transition"
                  >
                    Not now
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 pb-20">
        {isLoading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="w-8 h-8 animate-spin text-teal-400" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <div className="w-16 h-16 rounded-full flex items-center justify-center mb-4" style={{ background: 'var(--portal-surface)' }}>
              <Send className="w-8 h-8 text-teal-400" />
            </div>
            <p
              className="font-semibold mb-1"
              style={{ fontFamily: 'Space Grotesk, sans-serif', color: 'var(--portal-text-heading)' }}
            >
              Say hi! 👋
            </p>
            <p className="text-sm" style={{ fontFamily: 'Inter, sans-serif', color: 'var(--portal-muted)' }}>
              Send a message to {contactName || 'your contact'}.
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

      {/* Error Banner */}
      {error && (
        <div role="alert" className="px-4 py-2 bg-red-950/50 border-t border-red-800 text-sm text-red-400 text-center">
          {error}
          <button
            onClick={() => setError(null)}
            className="ml-2 underline hover:no-underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ARIA Intervention Modal */}
      {ariaIntervention && (
        <div className="px-4 py-3" style={{ background: 'var(--portal-surface-elevated)', borderTop: '1px solid var(--portal-border)' }}>
          <ARIARewriteModal
            payload={{
              aria_flagged: true,
              aria_mode: ariaIntervention.aria_mode,
              original_message: ariaIntervention.original_message,
              suggested_rewrite: ariaIntervention.suggested_rewrite || null,
              explanation: ariaIntervention.explanation || 'ARIA detected something in your message.',
              categories: ariaIntervention.categories || [],
              severity: ariaIntervention.severity,
              confidence_score: ariaIntervention.confidence_score,
            }}
            onUseRewrite={handleAriaUseRewrite}
            onEditRewrite={handleAriaEditRewrite}
            onCancel={handleAriaCancel}
            isSending={isSending}
            context="child"
          />
        </div>
      )}

      {/* Attachment Preview */}
      {attachmentPreview && (
        <div className="px-4 py-2" style={{ background: 'var(--portal-surface-elevated)', borderTop: '1px solid var(--portal-border)' }}>
          <div className="relative inline-block">
            <img
              src={attachmentPreview}
              alt="Attachment preview"
              className="h-20 w-20 object-cover rounded-lg"
              style={{ border: '1px solid var(--portal-border)' }}
            />
            <button
              onClick={clearAttachment}
              className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center hover:bg-red-600 transition-colors"
              aria-label="Remove attachment"
            >
              <X className="w-3 h-3 text-white" />
            </button>
          </div>
          <p className="text-xs mt-1" style={{ fontFamily: 'Inter, sans-serif', color: 'var(--portal-muted)' }}>
            {pendingAttachment?.name} ({((pendingAttachment?.size || 0) / 1024).toFixed(0)} KB)
          </p>
        </div>
      )}

      {/* Compose Area */}
      <div className="px-4 py-3 backdrop-blur-sm mb-16" style={{ background: 'var(--portal-surface-elevated)', borderTop: '1px solid var(--portal-border)' }}>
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
            className="p-3 rounded-xl transition-colors hover:text-teal-400"
            style={{ color: 'var(--portal-muted)' }}
            aria-label="Attach image"
          >
            <Paperclip className="w-5 h-5" />
          </button>

          <input
            ref={inputRef}
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message..."
            maxLength={2000}
            className="flex-1 px-4 py-3 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-colors"
            style={{ fontFamily: 'Inter, sans-serif', background: 'var(--portal-input-bg)', border: '1px solid var(--portal-input-border)', color: 'var(--portal-text)' }}
            disabled={isSending}
          />
          <button
            onClick={() => handleSend()}
            disabled={(!newMessage.trim() && !pendingAttachment) || isSending}
            className={cn(
              'p-3 rounded-xl transition-all duration-200',
              (newMessage.trim() || pendingAttachment)
                ? 'bg-gradient-to-r from-teal-500 to-emerald-500 text-white shadow-md shadow-teal-500/30 hover:scale-105 active:scale-95'
                : 'cursor-not-allowed',
            )}
            style={(newMessage.trim() || pendingAttachment) ? undefined : { background: 'var(--portal-surface)', color: 'var(--portal-muted)' }}
            aria-label="Send message"
          >
            {isSending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Send className="w-5 h-5" />
            )}
          </button>
        </div>
      </div>

      {/* Bottom Nav */}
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
        <div className="max-w-[75%] px-4 py-2.5 rounded-2xl" style={{ background: 'var(--portal-surface)', border: '1px solid var(--portal-border)' }}>
          <div className="flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-teal-400" />
            <p className="text-sm italic" style={{ fontFamily: 'Inter, sans-serif', color: 'var(--portal-muted)' }}>
              ARIA filtered this message for your safety
            </p>
          </div>
          <span className="text-[10px] mt-1 block" style={{ color: 'var(--portal-text-light)' }}>{time}</span>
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
            ? 'bg-gradient-to-r from-teal-500 to-emerald-500 text-white'
            : '',
        )}
        style={!isMine ? { background: 'var(--portal-surface)', color: 'var(--portal-text)' } : undefined}
      >
        {!isMine && (
          <p
            className="text-xs font-semibold mb-0.5 text-teal-300"
            style={{ fontFamily: 'Space Grotesk, sans-serif' }}
          >
            {message.sender_name}
          </p>
        )}

        {/* Attachment display */}
        {message.attachment_url && message.attachment_type === 'image' && (
          <div className="mb-2">
            <img
              src={message.attachment_url}
              alt={message.attachment_name || 'Image'}
              className="rounded-lg max-w-full max-h-60 object-cover cursor-pointer"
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
              'flex items-center gap-2 mb-2 px-3 py-2 rounded-lg text-sm',
              isMine ? 'bg-white/20 hover:bg-white/30' : '',
            )}
            style={!isMine ? { background: 'var(--portal-surface-elevated)' } : undefined}
          >
            <FileText className="w-4 h-4 flex-shrink-0" />
            <span className="truncate">{message.attachment_name || 'File'}</span>
          </a>
        )}

        {message.content && (
          <p className="text-sm leading-relaxed" style={{ fontFamily: 'Inter, sans-serif' }}>
            {message.content}
          </p>
        )}

        <div className="flex items-center justify-end gap-1 mt-1">
          {message.aria_flagged && !message.is_hidden && (
            <AlertTriangle className="w-3 h-3 text-amber-300" />
          )}
          <span
            className={cn(
              'text-[10px]',
              isMine ? 'text-white/70' : '',
            )}
            style={!isMine ? { color: 'var(--portal-text-light)' } : undefined}
          >
            {time}
          </span>
        </div>
      </div>
    </div>
  );
}
