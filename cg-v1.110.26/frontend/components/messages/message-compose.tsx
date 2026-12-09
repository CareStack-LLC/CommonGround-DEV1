'use client';

import { useState, useRef } from 'react';
import { messagesAPI, APIError, ARIAAnalysisResponse, Message, MessageAttachment, InterventionAction, SendMessageRequest } from '@/lib/api';
import { ARIARewriteModal, type ARIARewritePayload } from './aria-rewrite-modal';
import { trackFirstMessage } from '@/lib/analytics';
import {
  Send,
  Sparkles,
  Shield,
  AlertCircle,
  CheckCircle,
  Loader2,
  Paperclip,
  X,
  File,
  Image as ImageIcon,
  FileText,
  Music,
  Video as VideoIcon,
} from 'lucide-react';

interface MessageComposeProps {
  caseId?: string;
  familyFileId?: string;
  agreementId?: string;
  recipientId: string;
  onMessageSent: (message?: Message & { attachments?: MessageAttachment[] }) => void;
  ariaEnabled?: boolean;
  ariaMode?: 'off' | 'standard' | 'strict';
  onTyping?: () => void;
  onStopTyping?: () => void;
  /** Portal context — determines ARIA modal presentation */
  context?: 'parent' | 'child' | 'circle_contact';
  /** Starting text, e.g. an ARIA reply suggestion the parent chose. Remount (key) to apply a new one. */
  initialMessage?: string;
}

/** Extra fields the backend accepts on send that aren't in the shared SendMessageRequest type. */
type SendMessageWithAria = SendMessageRequest & {
  aria_accepted_rewrite: boolean;
  aria_rewrite_token?: string;
  /** From ARIA's 202: lets the server record what the parent did with the intervention. */
  aria_intervention_token?: string;
};

/** The backend may answer a send with a 202 rewrite suggestion instead of a saved message. */
type SendResult = Message & Partial<ARIARewritePayload> & { aria_flagged?: boolean };

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

interface AttachmentFile {
  id: string;
  file: File;
  preview?: string;
  uploading: boolean;
  uploaded: boolean;
  error?: string;
}

/**
 * Message Compose Component - Messages
 *
 * Features:
 * - ARIA Guardian integration
 * - Real-time tone analysis
 * - Organic minimalist design
 */
export function MessageCompose({
  caseId,
  familyFileId,
  agreementId,
  recipientId,
  onMessageSent,
  ariaEnabled = true,
  ariaMode = 'standard',
  onTyping,
  onStopTyping,
  context = 'parent',
  initialMessage,
}: MessageComposeProps) {
  const [message, setMessage] = useState(initialMessage ?? '');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [analysis, setAnalysis] = useState<ARIAAnalysisResponse | null>(null);
  const [ariaRewritePayload, setAriaRewritePayload] = useState<ARIARewritePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<AttachmentFile[]>([]);
  const [lastFlaggedAnalysis, setLastFlaggedAnalysis] = useState<ARIAAnalysisResponse | null>(null);
  const [lastFlaggedMessage, setLastFlaggedMessage] = useState<string | null>(null);
  // The ARIA intercept the next send answers: its signed token, ARIA's rewrite,
  // and whether the parent dismissed the suggestion to write their own.
  const [pendingIntervention, setPendingIntervention] = useState<{
    token: string;
    rewrite: string | null;
    rewriteToken: string | null;
    dismissed: boolean;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Helper functions for attachments
  const getFileIcon = (type: string) => {
    if (type.startsWith('image/')) return ImageIcon;
    if (type.startsWith('video/')) return VideoIcon;
    if (type.startsWith('audio/')) return Music;
    if (type.includes('pdf') || type.includes('document')) return FileText;
    return File;
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const MAX_SIZE = 150 * 1024 * 1024; // 150MB

    const tooLarge: string[] = [];
    const validFiles = files.filter(file => {
      if (file.size > MAX_SIZE) {
        tooLarge.push(file.name);
        return false;
      }
      return true;
    });
    if (tooLarge.length > 0) {
      setError(`${tooLarge.join(', ')} ${tooLarge.length === 1 ? 'is' : 'are'} over 150 MB. Choose a smaller file.`);
    }

    const newAttachments: AttachmentFile[] = validFiles.map(file => ({
      id: Math.random().toString(36).substring(7),
      file,
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
      uploading: false,
      uploaded: false,
    }));

    setAttachments(prev => [...prev, ...newAttachments]);

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments(prev => {
      const attachment = prev.find(a => a.id === id);
      if (attachment?.preview) {
        URL.revokeObjectURL(attachment.preview);
      }
      return prev.filter(a => a.id !== id);
    });
  };

  const uploadAttachment = async (messageId: string, attachment: AttachmentFile): Promise<{ success: boolean; attachment?: MessageAttachment; error?: string; isAriaBlock?: boolean }> => {
    try {
      setAttachments(prev =>
        prev.map(a => a.id === attachment.id ? { ...a, uploading: true } : a)
      );

      const uploadedAttachment = await messagesAPI.uploadAttachment(messageId, attachment.file);

      setAttachments(prev =>
        prev.map(a => a.id === attachment.id ? { ...a, uploading: false, uploaded: true } : a)
      );

      return { success: true, attachment: uploadedAttachment };
    } catch (error: unknown) {
      const errorMessage = errorText(error, 'Upload failed');
      console.error('Failed to upload attachment:', attachment.file.name, errorMessage, error);

      const isAriaBlock = errorMessage.includes('Image blocked by ARIA Safety Shield');

      // Check for ARIA Visual Shield Block
      if (isAriaBlock) {
        // We do NOT show the modal here anymore because the message is already "sent" (created).
        // Instead we allow the error to bubble up so we can delete the message.
        // But we still mark the local attachment as error.
      }

      setAttachments(prev =>
        prev.map(a => a.id === attachment.id ? {
          ...a,
          uploading: false,
          error: errorMessage
        } : a)
      );

      return { success: false, error: errorMessage, isAriaBlock };
    }
  };

  const handleAnalyze = async () => {
    if (!message.trim()) {
      setError('Write a message first, then ARIA can check it.');
      return;
    }

    try {
      setIsAnalyzing(true);
      setError(null);
      const result = await messagesAPI.analyze(message, { caseId, familyFileId });
      if (result.is_flagged) {
        setAriaRewritePayload({
          aria_flagged: true,
          aria_mode: ariaMode === 'strict' ? 'strict' : 'standard',
          original_message: message,
          suggested_rewrite: result.suggestion,
          explanation: result.explanation,
          categories: result.categories,
          toxicity_score: result.toxicity_score,
          // V2 Sentinel Shield enrichment
          v2_category_confidence: result.category_confidence,
          v2_window_heat: result.window_heat_score,
          v2_domain_scores: result.domain_scores,
          v2_session_patterns: result.session_patterns,
          v2_time_signals: result.time_frequency_flags,
          v2_recipient_coaching: result.recipient_coaching,
          v2_reporting_tags: result.reporting_tags,
          v2_legal_flags: result.legal_flags,
        });
        setLastFlaggedAnalysis(result);
        setLastFlaggedMessage(message);
      } else {
        setAnalysis(result);
      }
    } catch (err: unknown) {
      console.error('Analysis failed:', err);
      setError("ARIA couldn't check this message right now. You can still send it, or try again in a moment.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSendDirect = async (
    content: string,
    interventionAction?: InterventionAction,
    ariaAcceptedRewrite?: boolean,
    ariaRewriteToken?: string | null,
    ariaInterventionToken?: string | null,
  ) => {
    try {
      setIsSending(true);
      setError(null);

      // Determine content - use placeholder only if there are pending attachments
      const messageContent = content.trim() || (attachments.length > 0 ? '' : '');

      // If modifying, send the ORIGINAL toxic message as content (so backend creates flag),
      // and the NEW clean message as the final_message in intervention_action.
      // If sending anyway, content is already the toxic message.
      const payloadContent = (interventionAction?.action === 'modified' && lastFlaggedMessage && !ariaInterventionToken)
        ? lastFlaggedMessage
        : (messageContent || '(Attachment)');

      const request: SendMessageWithAria = {
        case_id: caseId,
        family_file_id: familyFileId,
        agreement_id: agreementId,
        recipient_id: recipientId,
        content: payloadContent,
        message_type: 'text',
        intervention_action: interventionAction,
        aria_accepted_rewrite: ariaAcceptedRewrite ?? false,
        ...(ariaRewriteToken ? { aria_rewrite_token: ariaRewriteToken } : {}),
        ...(ariaInterventionToken ? { aria_intervention_token: ariaInterventionToken } : {}),
      };
      const newMessage: SendResult = await messagesAPI.send(request);

      // ARIA v2: backend may return 202 with a rewrite suggestion instead of saving
      if (newMessage?.aria_flagged) {
        const payload = newMessage as unknown as ARIARewritePayload;
        setAriaRewritePayload(payload);
        setPendingIntervention(
          payload.intervention_token
            ? {
                token: payload.intervention_token,
                rewrite: payload.suggested_rewrite ?? null,
                rewriteToken: payload.rewrite_token ?? null,
                dismissed: false,
              }
            : null,
        );
        setIsSending(false);
        return;
      }
      setPendingIntervention(null);

      // Upload attachments if any
      const uploadErrorMessages: string[] = [];
      const uploadedAttachments: MessageAttachment[] = [];
      let hasAriaBlock = false;

      if (attachments.length > 0 && newMessage.id) {
        const uploadResults = await Promise.all(
          attachments.map(attachment => uploadAttachment(newMessage.id!, attachment))
        );

        // Collect successful attachments
        uploadResults.forEach(r => {
          if (r.success && r.attachment) {
            uploadedAttachments.push(r.attachment);
          }
        });

        // Collect errors
        uploadResults.forEach((r, index) => {
          if (!r.success) {
            const filename = attachments[index].file.name;
            if (r.isAriaBlock) {
              hasAriaBlock = true;
              // Extract reason if possible
              const reasonIndex = r.error?.indexOf('Image blocked by ARIA Safety Shield:');
              let reason = 'Content violation';
              if (reasonIndex !== -1 && r.error) {
                reason = r.error.substring(reasonIndex! + 'Image blocked by ARIA Safety Shield:'.length).trim();
              }
              uploadErrorMessages.push(`ARIA didn't allow ${filename} (${reason}). Remove it or choose a different file.`);
            } else {
              uploadErrorMessages.push(`We couldn't upload ${filename}. Try attaching it again.`);
            }
          }
        });
      }

      // Cleanup if ARIA blocked the image and it was an attachment-only message
      if (hasAriaBlock && newMessage.content === '(Attachment)' && uploadedAttachments.length === 0) {
        // Delete the message
        try {
          if (newMessage.id) {
            await messagesAPI.delete(newMessage.id);
          }
        } catch (delErr) {
          console.error("Failed to cleanup blocked message", delErr);
        }

        // Clear form state but KEEP error
        setMessage('');
        setAnalysis(null);
        setAttachments([]); // Clear attachments so they don't stay stuck

        if (uploadErrorMessages.length > 0) {
          setError(uploadErrorMessages[0]); // Show the first significant error
        }

        // DO NOT call onMessageSent, so it doesn't appear in the list
        return;
      }

      // Clear form state
      setMessage('');
      setAnalysis(null);
      setLastFlaggedAnalysis(null);
      setLastFlaggedMessage(null);
      setAttachments([]);

      // Show warning if some uploads failed (but message preserved)
      if (uploadErrorMessages.length > 0) {
        // If we are here, either it wasn't an ARIA block, or it had text content, or some attachments succeeded
        setError(`Message sent, but some attachments didn't go through. ${uploadErrorMessages.join(' ')}`);
      }

      // Construct final message with attachments for optimistic UI update
      const finalMessage = {
        ...newMessage,
        attachments: uploadedAttachments
      };

      trackFirstMessage();
      onMessageSent(finalMessage);
    } catch (err: unknown) {
      console.error('Failed to send message:', err);

      const status = err instanceof APIError ? err.status : undefined;
      let errorMessage = "We couldn't send your message. Check your connection and try again.";
      if (status === 401) {
        errorMessage = 'You were signed out. Sign in again, then resend your message.';
      } else if (status === 422) {
        errorMessage = "We couldn't send this message as written. Check it and try again.";
      } else if (status === 403) {
        errorMessage = "You can't send messages in this family file. Ask the other parent to check your access.";
      } else if (err instanceof Error && err.message) {
        errorMessage = err.message;
      }

      setError(errorMessage);
    } finally {
      setIsSending(false);
    }
  };

  const handleSendAnyway = () => {
    handleSendDirect(message, {
      action: 'sent_anyway',
      final_message: message
    });
  };

  // ARIA v2: User chose to use ARIA's contextual rewrite
  const handleUseARIARewrite = async (rewrittenContent: string) => {
    // The token only vouches for ARIA's exact wording; an edited rewrite is
    // re-analysed by the server instead.
    const token =
      ariaRewritePayload?.suggested_rewrite?.trim() === rewrittenContent.trim()
        ? ariaRewritePayload?.rewrite_token
        : null;
    const interventionToken = ariaRewritePayload?.intervention_token ?? null;
    setAriaRewritePayload(null);
    await handleSendDirect(
      rewrittenContent,
      token ? { action: 'accepted' } : { action: 'modified', final_message: rewrittenContent },
      true,
      token,
      interventionToken,
    );
  };

  // ARIA v2: Standard mode only — send original despite flagging
  const handleSendOriginalAnyway = async () => {
    const interventionToken = ariaRewritePayload?.intervention_token ?? null;
    setAriaRewritePayload(null);
    await handleSendDirect(message, { action: 'sent_anyway', final_message: message }, true, null, interventionToken);
  };

  // ARIA v2: Dismiss rewrite modal and let user edit in compose box
  const handleDismissRewriteModal = () => {
    setAriaRewritePayload(null);
    // Whatever they send next is their own wording instead of ARIA's.
    setPendingIntervention((p) => (p ? { ...p, dismissed: true } : p));
  };

  const handleCancel = () => {
    setAnalysis(null);
    setError(null);
  };

  const handleQuickSend = async () => {
    // Allow send if there's either a message or attachments
    if (!message.trim() && attachments.length === 0) {
      setError('Write a message or attach a file to send.');
      return;
    }

    // ARIA v2: Bypass pre-analysis and go straight to send.
    // The backend will return a 202 if a rewrite is needed.
    if (pendingIntervention) {
      // Answering an earlier ARIA intercept: report what the parent did with it.
      const usedRewrite =
        !pendingIntervention.dismissed &&
        pendingIntervention.rewrite?.trim() === message.trim();
      const action: InterventionAction = pendingIntervention.dismissed
        ? { action: 'rejected' }
        : usedRewrite
          ? { action: 'accepted' }
          : { action: 'modified', final_message: message };
      await handleSendDirect(
        message,
        action,
        false,
        usedRewrite ? pendingIntervention.rewriteToken : null,
        pendingIntervention.token,
      );
      return;
    }
    await handleSendDirect(message);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleQuickSend();
    }
  };

  return (
    <div className="space-y-4">
      {/* Error Alert */}
      {error && (
        <div role="alert" className="flex items-center gap-3 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-xl">
          <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
          <p className="text-sm text-cg-error-dark">{error}</p>
        </div>
      )}

      {/* ARIA v2 rewrite dialog. The compose form stays mounted behind it so focus can return to the draft. */}
      {ariaRewritePayload && (
        <ARIARewriteModal
          payload={ariaRewritePayload}
          onUseRewrite={handleUseARIARewrite}
          onEditRewrite={(startingContent) => {
            setMessage(startingContent);
            setAriaRewritePayload(null);
          }}
          onSendOriginal={ariaRewritePayload.aria_mode === 'standard' ? handleSendOriginalAnyway : undefined}
          onCancel={handleDismissRewriteModal}
          isSending={isSending}
          context={context}
        />
      )}

      {/* Compose Form */}
      {(
        <div className="space-y-4">
          {/* ARIA Status Indicator */}
          {ariaEnabled && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Shield className="h-4 w-4 text-cg-sage" aria-hidden="true" />
              <span>ARIA message coaching is on</span>
            </div>
          )}

          {/* Attachments Preview */}
          {attachments.length > 0 && (
            <ul className="flex flex-wrap gap-2 p-3 bg-muted rounded-lg border border-border" aria-label="Attachments">
              {attachments.map(attachment => {
                const FileIconComponent = getFileIcon(attachment.file.type);
                return (
                  <li
                    key={attachment.id}
                    className="relative bg-card border border-border rounded-lg p-2 pr-12"
                  >
                    <div className="flex items-center gap-2">
                      {attachment.preview ? (
                        <img
                          src={attachment.preview}
                          alt=""
                          className="w-12 h-12 object-cover rounded"
                        />
                      ) : (
                        <div aria-hidden="true" className="w-12 h-12 bg-muted rounded flex items-center justify-center">
                          <FileIconComponent className="w-6 h-6 text-muted-foreground" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate max-w-[150px]">
                          {attachment.file.name}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {formatFileSize(attachment.file.size)}
                        </p>
                        {attachment.uploading && (
                          <p className="text-sm text-cg-slate-dark flex items-center gap-1" role="status">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            Uploading…
                          </p>
                        )}
                        {attachment.uploaded && (
                          <p className="text-sm text-cg-sage-dark">Uploaded</p>
                        )}
                        {attachment.error && (
                          <p className="text-sm text-cg-error-dark">{attachment.error}</p>
                        )}
                      </div>
                    </div>
                    {!attachment.uploading && !attachment.uploaded && (
                      <button
                        aria-label={`Remove ${attachment.file.name}`}
                        type="button"
                        onClick={() => removeAttachment(attachment.id)}
                        className="absolute top-0 right-0 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:text-cg-error transition-colors"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Text Input */}
          <div className="relative">
            <label htmlFor="message-compose-input" className="sr-only">Message</label>
            <textarea
              id="message-compose-input"
              aria-describedby="message-compose-count message-compose-help"
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                onTyping?.();
              }}
              onBlur={onStopTyping}
              onKeyDown={handleKeyDown}
              placeholder="Type your message..."
              className={`w-full cg-input min-h-[100px] max-h-[200px] pr-36 pb-14 resize-none overflow-y-auto transition-opacity duration-300 ${isAnalyzing ? 'opacity-40' : ''}`}
              disabled={isSending || isAnalyzing}
            />

            {/* ARIA Mini-Guardian Splash (Analysis State) */}
            {isAnalyzing && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-card/70 rounded-xl" role="status">
                <div className="flex flex-col items-center animate-in fade-in duration-300">
                  <Shield className="h-6 w-6 text-cg-sage mb-2" aria-hidden="true" />
                  <p className="text-lg font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                    ARIA is checking your message…
                  </p>
                  <div className="flex gap-1 mt-1" aria-hidden="true">
                    <div className="w-1.5 h-1.5 bg-cg-sage rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                    <div className="w-1.5 h-1.5 bg-cg-sage rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                    <div className="w-1.5 h-1.5 bg-cg-sage rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                  </div>
                </div>
              </div>
            )}

            {/* Character Count */}
            <div id="message-compose-count" className={`absolute bottom-3 left-4 text-sm text-muted-foreground ${isAnalyzing ? 'opacity-0' : ''}`}>
              {message.length.toLocaleString()} of 10,000 characters
            </div>

            {/* Attachment & Send Buttons */}
            <div className={`absolute bottom-2 right-2 flex gap-1 ${isAnalyzing ? 'opacity-0 pointer-events-none' : ''}`}>
              {/* Attachment Button */}
              <button aria-label="Attach a file"
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSending || isAnalyzing}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-cg-sage hover:bg-cg-sage/10 transition-smooth disabled:opacity-50 disabled:cursor-not-allowed"
                title="Attach a file"
              >
                <Paperclip className="h-5 w-5" aria-hidden="true" />
              </button>

              {/* Preview Button */}
              <button
                aria-label="Check message with ARIA"
                type="button"
                onClick={handleAnalyze}
                disabled={!message.trim() || isAnalyzing || isSending}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-cg-amber-dark hover:bg-cg-amber-subtle transition-smooth disabled:opacity-50 disabled:cursor-not-allowed"
                title="Check message with ARIA"
              >
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </button>

              {/* Send Button */}
              <button aria-label="Send message"
                type="button"
                onClick={handleQuickSend}
                disabled={(!message.trim() && attachments.length === 0) || isAnalyzing || isSending}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-cg-sage text-white hover:bg-cg-sage-dark transition-smooth disabled:opacity-50 disabled:cursor-not-allowed"
                title="Send message"
              >
                <Send className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Hidden File Input */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv"
              onChange={handleFileSelect}
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
            />
          </div>

          {/* Analysis Result (Green - Message OK) */}
          {analysis && !analysis.is_flagged && (
            <div role="status" className="flex items-center gap-3 p-3 bg-cg-sage-subtle border border-border rounded-xl">
              <CheckCircle className="h-5 w-5 text-cg-sage-dark flex-shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <p className="text-sm font-medium text-cg-sage-dark">Your message looks calm.</p>
                <p className="text-sm text-foreground">ARIA didn&apos;t find anything likely to start an argument.</p>
              </div>
            </div>
          )}

          {/* Help Text */}
          <div className="flex items-start gap-2 text-sm text-muted-foreground">
            <Shield className="h-4 w-4 text-cg-sage flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p id="message-compose-help">
                <span className="font-medium text-foreground">Tip:</span>{' '}
                {ariaEnabled
                  ? 'Press Enter to send, Shift+Enter for a new line. ARIA checks your message before it goes.'
                  : 'Use the sparkle button to check your message with ARIA before you send it.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
