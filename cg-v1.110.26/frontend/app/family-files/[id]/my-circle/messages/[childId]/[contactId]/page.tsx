'use client';

import { useState, useEffect, useRef, use } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Send,
  Loader2,
  Shield,
  AlertTriangle,
  MessageCircle,
  User,
  Paperclip,
  X,
  FileText,
} from 'lucide-react';
import { circleMessagesAPI, circleAPI, familyFilesAPI, CircleMessageData } from '@/lib/api';
import {
  sendCircleMessage,
  uploadCirclePicture,
  rewriteTokenFor,
  type AiReviewMarker,
  type HeldPayload,
} from '@/lib/circle-chat';
import { ARIARewriteModal } from '@/components/messages/aria-rewrite-modal';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];

interface PageParams {
  params: Promise<{ id: string; childId: string; contactId: string }>;
}

export default function ParentChatViewPage({ params }: PageParams) {
  const resolvedParams = use(params);
  const { id: familyFileId, childId, contactId } = resolvedParams;
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [messages, setMessages] = useState<CircleMessageData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [childName, setChildName] = useState('');
  const [contactName, setContactName] = useState('');

  // ARIA intervention state
  const [ariaIntervention, setAriaIntervention] = useState<HeldPayload | null>(null);
  const [pendingMessageContent, setPendingMessageContent] = useState<string>('');
  const [pendingAttachmentData, setPendingAttachmentData] = useState<{ url: string; type: string; name: string; size: number } | null>(null);

  // Attachment state
  const [pendingAttachment, setPendingAttachment] = useState<File | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadInitialData();
  }, [childId, contactId]);

  useEffect(() => {
    // Auto-scroll to bottom on new messages
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Poll for new messages every 10 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      loadMessages(true);
    }, 10000);
    return () => clearInterval(interval);
  }, [childId, contactId]);

  // Cleanup preview URL on unmount
  useEffect(() => {
    return () => {
      if (attachmentPreview) URL.revokeObjectURL(attachmentPreview);
    };
  }, [attachmentPreview]);

  async function loadInitialData() {
    try {
      setIsLoading(true);

      // Load child and contact info
      const [childrenList, contactsList] = await Promise.all([
        familyFilesAPI.getChildren(familyFileId),
        circleAPI.list(familyFileId),
      ]);

      const child = childrenList.items.find((c: { id: string }) => c.id === childId);
      const contact = contactsList.items.find((c: { id: string }) => c.id === contactId);

      if (child) setChildName(child.first_name);
      if (contact) setContactName(contact.contact_name);

      // Load messages
      await loadMessages(false);
    } catch (err) {
      console.error('Error loading chat data:', err);
      setError("We couldn't load this conversation. Check your connection and refresh the page.");
    } finally {
      setIsLoading(false);
    }
  }

  async function loadMessages(silent = false) {
    try {
      const result = await circleMessagesAPI.getConversationAsParent(childId, contactId, 0, 100);
      setMessages(result.items);
    } catch (err) {
      if (!silent) {
        console.error('Error loading messages:', err);
      }
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = '.' + file.name.split('.').pop()?.toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setError(`That file type can't be sent. Choose a ${ALLOWED_EXTENSIONS.join(', ')} image.`);
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setError('That image is larger than 10 MB. Choose a smaller one.');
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

  async function handleSend(overrideContent?: string, rewriteToken?: string) {
    const content = overrideContent || newMessage.trim() || (pendingAttachment ? 'Sent an image' : '');
    if (!content && !pendingAttachment && !pendingAttachmentData) return;
    if (isSending) return;

    const currentAttachment = pendingAttachment;

    try {
      setIsSending(true);
      setError(null);

      let attachmentData = pendingAttachmentData || undefined;

      // The server checks the picture before accepting it; a refusal throws
      // with the server's wording and is shown below.
      if (currentAttachment && !attachmentData) {
        setIsUploading(true);
        try {
          attachmentData = await uploadCirclePicture('parent', currentAttachment, childId);
        } finally {
          setIsUploading(false);
        }
      }

      const result = await sendCircleMessage('parent', {
        child_id: childId,
        // Posts into this child <-> contact conversation: the server delivers
        // it to the child and shows it to the contact, marked as from you.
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
        // Refused by the server. Nothing was delivered.
        setAriaIntervention(null);
        setPendingMessageContent('');
        setPendingAttachmentData(null);
        setError(result.message);
        return;
      }

      if (result.type === 'held') {
        setAriaIntervention(result.payload);
        setPendingMessageContent(content);
        setPendingAttachmentData(attachmentData || null);
        return;
      }

      // Message sent successfully
      setAriaIntervention(null);
      setPendingMessageContent('');
      setPendingAttachmentData(null);
      setNewMessage('');
      clearAttachment();
      inputRef.current?.focus();

      // Reload messages to show the new one
      await loadMessages(true);
    } catch (err) {
      console.error('Error sending message:', err);
      setError(err instanceof Error && err.message ? err.message : "We couldn't send your message. Check your connection and try again.");
    } finally {
      setIsSending(false);
    }
  }

  function handleAriaUseRewrite(rewrittenContent: string) {
    // ARIA's own wording goes with its signed token. Edited wording is
    // checked again by the server.
    const token = rewriteTokenFor(ariaIntervention, rewrittenContent);
    setAriaIntervention(null);
    handleSend(rewrittenContent, token);
  }

  function handleAriaEditRewrite(startingContent: string) {
    setAriaIntervention(null);
    setNewMessage(startingContent);
    inputRef.current?.focus();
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

  function formatTime(dateStr: string): string {
    const date = new Date(dateStr);
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function formatDate(dateStr: string): string {
    const date = new Date(dateStr);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const isYesterday = date.toDateString() === yesterday.toDateString();

    if (isToday) return 'Today';
    if (isYesterday) return 'Yesterday';
    return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  }

  // Group messages by date
  function getMessageGroups(): { date: string; messages: CircleMessageData[] }[] {
    const groups: { date: string; messages: CircleMessageData[] }[] = [];
    let currentDate = '';

    for (const msg of messages) {
      const msgDate = new Date(msg.sent_at).toDateString();
      if (msgDate !== currentDate) {
        currentDate = msgDate;
        groups.push({ date: msg.sent_at, messages: [msg] });
      } else {
        groups[groups.length - 1].messages.push(msg);
      }
    }
    return groups;
  }

  if (isLoading) {
    return (
      <ProtectedRoute>
        <div className="min-h-screen bg-background pb-20 lg:pb-0">
          <Navigation />
          <div className="flex flex-col items-center justify-center py-32">
            <Loader2 className="h-10 w-10 animate-spin text-cg-sage" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground font-medium" role="status">Loading conversation…</p>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  const messageGroups = getMessageGroups();

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0 flex flex-col">
        <Navigation />
        <PageContainer background="transparent">
          <div className="flex flex-col h-[calc(100vh-180px)]">
            {/* Chat Header */}
            <div className="flex items-center gap-3 pb-4 border-b border-border mb-4">
              <Link
                href={`/family-files/${familyFileId}/my-circle?tab=messages`}
                aria-label="Back to Circle messages"
                className="w-11 h-11 rounded-lg hover:bg-muted flex items-center justify-center transition-colors flex-shrink-0"
              >
                <ArrowLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </Link>

              <MessageCircle className="h-5 w-5 text-cg-sage flex-shrink-0" aria-hidden="true" />

              <div className="flex-1 min-w-0">
                <h1 className="font-bold text-foreground truncate">
                  {contactName} &amp; {childName}
                </h1>
                <p className="text-sm text-muted-foreground flex items-center gap-1">
                  <Shield className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                  Monitored by ARIA &middot; Parent view
                </p>
              </div>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto space-y-6 pb-4">
              {messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <MessageCircle className="h-8 w-8 text-muted-foreground mb-4" aria-hidden="true" />
                  <h3 className="font-semibold text-foreground mb-1">No messages yet</h3>
                  <p className="text-sm text-muted-foreground max-w-xs">
                    Send a message to start the conversation between you and {contactName} about {childName}.
                  </p>
                </div>
              ) : (
                messageGroups.map((group, gi) => (
                  <div key={gi}>
                    {/* Date Separator */}
                    <div className="flex items-center justify-center mb-4">
                      <span className="px-3 py-1 bg-muted rounded-full text-sm text-muted-foreground font-medium">
                        {formatDate(group.date)}
                      </span>
                    </div>

                    {/* Messages */}
                    <div className="space-y-2">
                      {group.messages.map((msg) => {
                        const isParent = msg.sender_type === 'parent_a' || msg.sender_type === 'parent_b';
                        const isChild = msg.sender_type === 'child';

                        return (
                          <div key={msg.id}>
                            <div
                              className={`flex ${isParent ? 'justify-end' : 'justify-start'}`}
                            >
                              <div className={`max-w-[75%] ${isParent ? 'order-1' : ''}`}>
                                {/* Sender Name (a parent's name too: it may be either parent) */}
                                {(
                                  <div className={`flex items-center gap-1.5 mb-1 px-1 ${isParent ? 'justify-end' : ''}`}>
                                    <User aria-hidden="true" className={`h-3.5 w-3.5 ${
                                      isChild ? 'text-cg-slate' : 'text-cg-sage'
                                    }`} />
                                    <span className="text-sm font-medium text-muted-foreground">
                                      {msg.sender_name}
                                    </span>
                                  </div>
                                )}

                                {/* Message Bubble */}
                                <div
                                  className={`rounded-2xl px-4 py-2.5 ${
                                    isParent
                                      ? 'bg-cg-sage text-white rounded-br-md'
                                      : isChild
                                        ? 'bg-cg-slate-subtle text-foreground rounded-bl-md'
                                        : 'bg-card border border-border text-foreground rounded-bl-md'
                                  }`}
                                >
                                  {/* Attachment display */}
                                  {msg.attachment_url && msg.attachment_type === 'image' && (
                                    <a
                                      href={msg.attachment_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block mb-2"
                                      aria-label={`Open image ${msg.attachment_name || ''} in a new tab`.replace('  ', ' ')}
                                    >
                                      <img
                                        src={msg.attachment_url}
                                        alt={msg.attachment_name || 'Shared image'}
                                        className="rounded-lg max-w-full max-h-60 object-cover"
                                        loading="lazy"
                                      />
                                    </a>
                                  )}

                                  {msg.attachment_url && msg.attachment_type !== 'image' && (
                                    <a
                                      href={msg.attachment_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className={`flex items-center gap-2 mb-2 px-3 py-2 rounded-lg text-sm ${
                                        isParent ? 'bg-white/20 hover:bg-white/30' : 'bg-muted hover:bg-muted/80'
                                      }`}
                                    >
                                      <FileText className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                                      <span className="truncate">{msg.attachment_name || 'File'}</span>
                                    </a>
                                  )}

                                  {msg.content && (
                                    <p className="text-sm whitespace-pre-wrap break-words">{msg.content}</p>
                                  )}
                                  <div className={`flex items-center gap-1.5 mt-1 ${
                                    isParent ? 'justify-end' : 'justify-start'
                                  }`}>
                                    <span className={`text-xs ${
                                      isParent ? 'text-white' : 'text-muted-foreground'
                                    }`}>
                                      {formatTime(msg.sent_at)}
                                    </span>
                                  </div>
                                </div>

                                {/* ARIA Flag Indicator */}
                                {msg.aria_flagged && (
                                  <div className="flex items-center gap-1 px-1 mt-1">
                                    <AlertTriangle className="h-3.5 w-3.5 text-cg-amber" aria-hidden="true" />
                                    <span className="text-xs text-cg-amber-dark font-medium">
                                      Flagged by ARIA: {msg.aria_category || 'Review needed'}
                                    </span>
                                  </div>
                                )}

                                {/* Parent oversight: what the server withholds from the child */}
                                {msg.is_hidden && (
                                  <p className="text-xs text-muted-foreground px-1 mt-1">
                                    Hidden from {childName || 'your child'} and {contactName || 'the contact'}. Only parents can read it.
                                  </p>
                                )}
                                {msg.original_content && (
                                  <p className="text-xs text-muted-foreground px-1 mt-1">
                                    Original wording: &ldquo;{msg.original_content}&rdquo;
                                  </p>
                                )}
                                {(msg as CircleMessageData & AiReviewMarker).unreviewed_by_ai && (
                                  <p className="text-xs text-muted-foreground px-1 mt-1">
                                    The AI check was unavailable for this message. It passed the word-pattern check only.
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Error Banner */}
            {error && (
              <div role="alert" className="bg-cg-error-subtle border border-cg-error-subtle rounded-xl p-3 mb-2 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-cg-error flex-shrink-0" aria-hidden="true" />
                <p className="text-sm text-cg-error-dark flex-1">{error}</p>
                <button type="button" onClick={() => setError(null)} className="min-h-11 px-2 text-cg-error-dark hover:underline text-sm font-medium">
                  Dismiss
                </button>
              </div>
            )}

            {/* ARIA Intervention Modal */}
            {ariaIntervention && (
              <div className="pb-3">
                <ARIARewriteModal
                  payload={{
                    aria_flagged: true,
                    aria_mode: ariaIntervention.aria_mode,
                    original_message: ariaIntervention.original_message,
                    suggested_rewrite: ariaIntervention.suggested_rewrite || null,
                    explanation: ariaIntervention.explanation || 'This message was not delivered as written.',
                    categories: ariaIntervention.categories || [],
                    severity: ariaIntervention.severity,
                  }}
                  onUseRewrite={handleAriaUseRewrite}
                  onEditRewrite={handleAriaEditRewrite}
                  onCancel={handleAriaCancel}
                  isSending={isSending}
                  context="parent"
                />
              </div>
            )}

            {/* Attachment Preview */}
            {attachmentPreview && (
              <div className="pb-2">
                <div className="relative inline-block">
                  <img
                    src={attachmentPreview}
                    alt="Attachment preview"
                    className="h-20 w-20 object-cover rounded-lg border border-border"
                  />
                  <button
                    type="button"
                    onClick={clearAttachment}
                    className="absolute -top-3 -right-3 w-8 h-8 bg-cg-error rounded-full flex items-center justify-center hover:bg-cg-error-dark transition-colors before:absolute before:-inset-1.5 before:content-['']"
                    aria-label="Remove attachment"
                  >
                    <X className="w-4 h-4 text-white" aria-hidden="true" />
                  </button>
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  {pendingAttachment?.name} ({((pendingAttachment?.size || 0) / 1024).toFixed(0)} KB)
                </p>
              </div>
            )}

            {/* Message Input */}
            <div className="border-t border-border pt-3">
              <div className="flex items-end gap-2">
                {/* Hidden file input */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  onChange={handleFileSelect}
                  className="hidden"
                  aria-label="Choose an image to attach"
                  tabIndex={-1}
                />

                {/* Attachment button */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isSending}
                  className="w-11 h-11 rounded-xl border-2 border-border hover:bg-muted flex items-center justify-center transition-colors text-muted-foreground hover:text-cg-sage flex-shrink-0"
                  aria-label="Attach image"
                >
                  <Paperclip className="h-5 w-5" aria-hidden="true" />
                </button>

                <div className="flex-1 relative">
                  <label htmlFor="circle-parent-message" className="block text-sm font-medium text-foreground mb-1">
                    Your message
                  </label>
                  <textarea
                    id="circle-parent-message"
                    ref={inputRef}
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Message as parent…"
                    rows={1}
                    className="w-full px-4 py-3 bg-card border-2 border-border rounded-2xl focus:ring-2 focus:ring-cg-sage focus:border-cg-sage text-foreground placeholder:text-muted-foreground resize-none text-sm"
                    style={{ maxHeight: '120px' }}
                    onInput={(e) => {
                      const target = e.target as HTMLTextAreaElement;
                      target.style.height = 'auto';
                      target.style.height = `${Math.min(target.scrollHeight, 120)}px`;
                    }}
                  />
                </div>
                <button
                  type="button"
                  aria-label={isSending ? 'Sending message' : 'Send message'}
                  onClick={() => handleSend()}
                  disabled={(!newMessage.trim() && !pendingAttachment) || isSending}
                  className="w-11 h-11 rounded-xl bg-cg-sage text-white flex items-center justify-center hover:bg-cg-sage-dark disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex-shrink-0"
                >
                  {isSending ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="text-sm text-muted-foreground mt-1.5 text-center">
                {childName && contactName
                  ? `${childName} and ${contactName} both see this, marked as from you. It's checked like any message to a child.`
                  : "Your child and this contact both see this, marked as from you. It's checked like any message to a child."}
              </p>
            </div>
          </div>
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
