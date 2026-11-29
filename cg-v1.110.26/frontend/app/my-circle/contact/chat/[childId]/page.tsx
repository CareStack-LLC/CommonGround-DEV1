'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { ArrowLeft, Send, Shield, Loader2, AlertTriangle, Paperclip, X, FileText, UserRound } from 'lucide-react';
import { circleMessagesAPI, CircleMessageData, CircleARIAInterventionPayload } from '@/lib/api';
import { ARIARewriteModal } from '@/components/messages/aria-rewrite-modal';
import { useRealtimeCircleMessages } from '@/hooks/use-realtime-circle-messages';
import { cn } from '@/lib/utils';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];

export default function ContactChatPage() {
  const router = useRouter();
  const params = useParams();
  const childId = params.childId as string;

  const [messages, setMessages] = useState<CircleMessageData[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [childName, setChildName] = useState('');
  const [contactId, setContactId] = useState('');
  const [error, setError] = useState<string | null>(null);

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

  // Auto-scroll to bottom
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  // Realtime updates
  useRealtimeCircleMessages({
    childId,
    participantId: contactId || null,
    onNewMessage: (message) => {
      setMessages((prev) => {
        // Avoid duplicates
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });
      scrollToBottom();

      // Mark incoming messages as read
      if (message.recipient_id === contactId) {
        circleMessagesAPI.markReadAsContact(message.id).catch(console.error);
      }
    },
  });

  useEffect(() => {
    // isLoading starts true; all state updates below happen after an await,
    // which keeps setState out of the synchronous effect body.
    async function loadChat() {
      try {
        // Get user data
        const userStr = localStorage.getItem('circle_user');
        if (!userStr) {
          router.push('/my-circle/contact');
          return;
        }
        const user = JSON.parse(userStr);

        // Load conversations to get child name
        const conversations = await circleMessagesAPI.getConversationsAsContact();
        setContactId(user.contactId);
        const conv = conversations.items.find((c) => c.child_id === childId);
        if (conv) {
          setChildName(conv.partner_name);
        }

        // Load messages
        const result = await circleMessagesAPI.getConversationAsContact(childId);
        // Reverse to show oldest first
        setMessages(result.items.reverse());

        // Mark unread messages as read
        for (const msg of result.items) {
          if (!msg.is_read && msg.recipient_id === user.contactId) {
            circleMessagesAPI.markReadAsContact(msg.id).catch(console.error);
          }
        }
      } catch (err) {
        console.error('Error loading chat:', err);
        setError("We couldn't load your messages. Check your connection and refresh the page.");
      } finally {
        setIsLoading(false);
      }
    }
    void loadChat();
  }, [childId, router]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  // Cleanup preview URL on unmount
  useEffect(() => {
    return () => {
      if (attachmentPreview) URL.revokeObjectURL(attachmentPreview);
    };
  }, [attachmentPreview]);



  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = '.' + file.name.split('.').pop()?.toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setError(`That file type can't be sent. Choose a photo (${ALLOWED_EXTENSIONS.join(', ')}).`);
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setError('That photo is too large. Choose one under 10 MB.');
      return;
    }

    if (attachmentPreview) URL.revokeObjectURL(attachmentPreview);
    const previewUrl = URL.createObjectURL(file);
    setAttachmentPreview(previewUrl);
    setPendingAttachment(file);
    setError(null);

    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function clearAttachment() {
    if (attachmentPreview) URL.revokeObjectURL(attachmentPreview);
    setAttachmentPreview(null);
    setPendingAttachment(null);
  }

  async function handleSend(overrideContent?: string, ariaAccepted?: boolean, interventionAction?: string) {
    const content = overrideContent || newMessage.trim() || (pendingAttachment ? 'Sent an image' : '');
    if (!content && !pendingAttachment && !pendingAttachmentData) return;
    if (isSending) return;

    const currentAttachment = pendingAttachment;
    if (!overrideContent) {
      setNewMessage('');
      clearAttachment();
    }
    setIsSending(true);

    try {
      let attachmentData = pendingAttachmentData || undefined;

      if (currentAttachment && !attachmentData) {
        setIsUploading(true);
        try {
          attachmentData = await circleMessagesAPI.uploadAttachmentAsContact(currentAttachment);
        } finally {
          setIsUploading(false);
        }
      }

      const result = await circleMessagesAPI.sendAsContact({
        child_id: childId,
        recipient_id: childId,
        recipient_type: 'child',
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
      setError("Your message wasn't sent. Check your connection and try again.");
      if (!overrideContent) setNewMessage(content);
    } finally {
      setIsSending(false);
      inputRef.current?.focus();
    }
  }

  function handleAriaUseRewrite(rewrittenContent: string) {
    setAriaIntervention(null);
    handleSend(rewrittenContent, true, 'accepted');
  }

  function handleAriaEditRewrite(startingContent: string) {
    setAriaIntervention(null);
    setNewMessage(startingContent);
    inputRef.current?.focus();
  }

  function handleAriaSendOriginal() {
    setAriaIntervention(null);
    handleSend(pendingMessageContent, false, 'sent_anyway');
  }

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
    <div className="h-screen flex flex-col bg-background">
      {/* Header */}
      <header className="flex items-center gap-3 px-4 py-3 bg-card border-b border-border sticky top-0 z-10">
        <button
          type="button"
          onClick={() => router.push('/my-circle/contact/dashboard')}
          className="w-11 h-11 flex items-center justify-center rounded-xl hover:bg-muted transition-colors"
          aria-label="Back to dashboard"
        >
          <ArrowLeft className="w-5 h-5 text-foreground" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-10 h-10 rounded-full bg-cg-sage-subtle flex items-center justify-center">
            <UserRound className="w-5 h-5 text-cg-sage" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-foreground truncate">
              {childName || 'Chat'}
            </h1>
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <Shield className="w-4 h-4 text-cg-sage" aria-hidden="true" />
              <span>ARIA monitored</span>
            </div>
          </div>
        </div>
      </header>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3" aria-live="polite">
        {isLoading ? (
          <div role="status" className="flex items-center justify-center gap-2 h-full text-muted-foreground">
            <Loader2 className="w-8 h-8 animate-spin text-cg-sage" aria-hidden="true" />
            <span>Loading messages…</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <Send className="w-8 h-8 text-cg-sage mb-4" aria-hidden="true" />
            <p className="text-foreground font-semibold mb-1">
              No messages yet
            </p>
            <p className="text-sm text-muted-foreground">
              Messages with {childName || 'this child'} show up here. Send one below to say hello. ARIA checks every message for safety.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              isMine={msg.sender_id === contactId}
            />
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Error Banner */}
      {error && (
        <div role="alert" className="px-4 py-2 bg-cg-error-subtle border-t border-cg-error/30 text-sm text-cg-error flex items-center justify-center gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="min-h-11 px-2 underline hover:no-underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ARIA Intervention Modal */}
      {ariaIntervention && (
        <div className="px-4 py-3 bg-card border-t border-border">
          <ARIARewriteModal
            payload={{
              aria_flagged: true,
              aria_mode: ariaIntervention.aria_mode,
              original_message: ariaIntervention.original_message,
              suggested_rewrite: ariaIntervention.suggested_rewrite || null,
              explanation: ariaIntervention.explanation || 'ARIA detected a potential concern.',
              categories: ariaIntervention.categories || [],
              severity: ariaIntervention.severity,
              confidence_score: ariaIntervention.confidence_score,
            }}
            onUseRewrite={handleAriaUseRewrite}
            onEditRewrite={handleAriaEditRewrite}
            onSendOriginal={handleAriaSendOriginal}
            onCancel={handleAriaCancel}
            isSending={isSending}
            context="circle_contact"
          />
        </div>
      )}

      {/* Attachment Preview */}
      {attachmentPreview && (
        <div className="px-4 py-2 bg-card border-t border-border">
          <div className="relative inline-block">
            <img
              src={attachmentPreview}
              alt="Attachment ready to send"
              className="h-20 w-20 object-cover rounded-lg border border-border"
            />
            <button
              type="button"
              onClick={clearAttachment}
              className="absolute -top-3 -right-3 w-11 h-11 flex items-center justify-center"
              aria-label="Remove photo"
            >
              <span className="w-6 h-6 bg-cg-error rounded-full flex items-center justify-center hover:bg-cg-error-dark transition-colors">
                <X className="w-4 h-4 text-white" aria-hidden="true" />
              </span>
            </button>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {pendingAttachment?.name} ({((pendingAttachment?.size || 0) / 1024).toFixed(0)} KB)
          </p>
        </div>
      )}

      {/* Compose Area */}
      <div className="px-4 py-3 bg-card border-t border-border">
        <label htmlFor="contact-child-message" className="block max-w-3xl mx-auto mb-1 text-sm font-medium text-foreground">
          Message {childName || 'this child'}
        </label>
        <div className="flex items-center gap-2 max-w-3xl mx-auto">
          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Choose a photo to send"
            tabIndex={-1}
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={handleFileSelect}
            className="hidden"
          />

          {/* Attachment button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isSending}
            className="w-12 h-12 flex items-center justify-center rounded-xl hover:bg-muted transition-colors text-muted-foreground hover:text-cg-sage"
            aria-label="Attach a photo"
          >
            <Paperclip className="w-5 h-5" aria-hidden="true" />
          </button>

          <input
            id="contact-child-message"
            ref={inputRef}
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message…"
            maxLength={2000}
            className="flex-1 min-h-11 px-4 py-3 bg-card rounded-xl border border-border focus:ring-2 focus:ring-cg-sage focus:border-cg-sage outline-none transition-colors text-foreground placeholder:text-muted-foreground"
            disabled={isSending}
          />
          <button
            type="button"
            onClick={() => handleSend()}
            disabled={(!newMessage.trim() && !pendingAttachment) || isSending}
            className={cn(
              'w-12 h-12 flex items-center justify-center rounded-xl transition-colors',
              (newMessage.trim() || pendingAttachment)
                ? 'bg-cg-sage text-white hover:bg-cg-sage-dark'
                : 'bg-muted text-muted-foreground cursor-not-allowed',
            )}
            aria-label={isUploading ? 'Uploading photo' : 'Send message'}
          >
            {isSending ? (
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* ARIA Shield */}
        <div className="flex items-center justify-center gap-1.5 mt-2 text-sm text-muted-foreground">
          <Shield className="w-4 h-4 text-cg-sage" aria-hidden="true" />
          <span>Messages monitored by ARIA for child safety</span>
        </div>
      </div>
    </div>
  );
}

function MessageBubble({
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

  // Hidden message (severe ARIA flag)
  if (message.is_hidden) {
    return (
      <div className={cn('flex', isMine ? 'justify-end' : 'justify-start')}>
        <div className="max-w-[75%] px-4 py-2.5 rounded-2xl bg-muted border border-border">
          <p className="text-sm text-muted-foreground italic">
            This message was filtered for safety
          </p>
          <span className="text-xs text-muted-foreground mt-1 block">{time}</span>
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
            : 'bg-muted text-foreground',
        )}
      >
        {/* Sender name for received messages */}
        {!isMine && (
          <p className="text-sm font-semibold mb-0.5 text-muted-foreground">
            {message.sender_name}
          </p>
        )}

        {/* Attachment display */}
        {message.attachment_url && message.attachment_type === 'image' && (
          <a
            href={message.attachment_url}
            target="_blank"
            rel="noopener noreferrer"
            className="block mb-2"
            aria-label={`Open ${message.attachment_name || 'photo'} in a new tab`}
          >
            <img
              src={message.attachment_url}
              alt={message.attachment_name || 'Photo'}
              className="rounded-lg max-w-full max-h-60 object-cover"
              loading="lazy"
            />
          </a>
        )}

        {message.attachment_url && message.attachment_type !== 'image' && (
          <a
            href={message.attachment_url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'flex items-center gap-2 mb-2 px-3 py-2 rounded-lg text-sm',
              isMine ? 'bg-cg-sage-dark hover:bg-cg-sage-deep' : 'bg-background hover:bg-muted',
            )}
          >
            <FileText className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
            <span className="truncate">{message.attachment_name || 'File'}</span>
          </a>
        )}

        {message.content && (
          <p className="text-sm leading-relaxed">
            {message.content}
          </p>
        )}

        <div className="flex items-center justify-end gap-1 mt-1">
          {/* ARIA flag indicator */}
          {message.aria_flagged && !message.is_hidden && (
            <>
              <AlertTriangle className={cn('w-3.5 h-3.5', isMine ? 'text-white' : 'text-cg-amber')} aria-hidden="true" />
              <span className="sr-only">Flagged by ARIA</span>
            </>
          )}
          <span
            className={cn(
              'text-xs',
              isMine ? 'text-white' : 'text-muted-foreground',
            )}
          >
            {time}
          </span>
        </div>
      </div>
    </div>
  );
}
