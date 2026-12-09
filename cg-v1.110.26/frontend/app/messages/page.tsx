'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { familyFilesAPI, agreementsAPI, messagesAPI, familyMessagingAPI, FamilyFile, FamilyFileDetail, Agreement, Message, ParentChildThreadSummary } from '@/lib/api';
import { useRealtimeMessages } from '@/hooks/use-realtime-messages';
import { useRealtimeTyping } from '@/hooks/use-realtime-typing';
import { useRealtimePresence } from '@/hooks/use-realtime-presence';
import { OnlineDot } from '@/components/presence-indicator';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { MessageCompose } from '@/components/messages/message-compose';
import { ARIAReplySuggestion } from '@/components/messages/aria-reply-suggestion';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  MessageSquare,
  Shield,
  Send,
  Phone,
  Video,
  ChevronLeft,
  ArrowLeft,
  CheckCheck,
  AlertTriangle,
  Sparkles,
  Users,
  FileText,
  Plus,
  Music,
  ThumbsUp,
  Scale,
  X,
  Heart,
} from 'lucide-react';

// Welcome disclaimer (Radix dialog). Closing it any way counts as having read it.
function WelcomeDisclaimer({ open, onAccept }: { open: boolean; onAccept: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onAccept(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader className="text-center sm:text-center">
          <Shield className="w-8 h-8 text-[var(--portal-primary)] mx-auto mb-2" aria-hidden="true" />
          <DialogTitle className="text-2xl font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
            Before you begin
          </DialogTitle>
          <DialogDescription className="text-base">
            CommonGround helps you and the other parent talk with less conflict and more clarity, for your kids.
          </DialogDescription>
        </DialogHeader>

        {/* Key Points */}
        <ul className="space-y-3">
          <li className="flex items-start gap-3 p-3 bg-muted rounded-xl">
            <Sparkles className="w-5 h-5 text-[var(--portal-primary)] flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground text-sm">ARIA suggests; you decide</p>
              <p className="text-sm text-muted-foreground">ARIA reads your message before it sends and may suggest a calmer way to say the same thing. You choose what to send.</p>
            </div>
          </li>

          <li className="flex items-start gap-3 p-3 bg-muted rounded-xl">
            <Scale className="w-5 h-5 text-[var(--portal-primary)] flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground text-sm">Everything is on the record</p>
              <p className="text-sm text-muted-foreground">Every message is encrypted, timestamped and kept. Judges, attorneys and assigned professionals can review it. Once sent, a message can&apos;t be deleted.</p>
            </div>
          </li>

          <li className="flex items-start gap-3 p-3 bg-cg-amber-subtle rounded-xl border border-border">
            <AlertTriangle className="w-5 h-5 text-cg-amber-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground text-sm">Write as if a judge is reading</p>
              <p className="text-sm text-muted-foreground">One might be. Keep it about your kids, keep it respectful, and let ARIA help when things feel heated.</p>
            </div>
          </li>
        </ul>

        {/* Footer */}
        <div className="pt-4 border-t border-border">
          <Button onClick={onAccept} className="w-full">
            Start messaging
          </Button>
          <p className="text-sm text-muted-foreground text-center mt-3">
            By continuing, you agree to communicate respectfully through CommonGround.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface FamilyFileWithAgreements {
  familyFile: FamilyFile | FamilyFileDetail;
  agreements: Agreement[];
}

/**
 * Messages between the two parents, with ARIA message coaching.
 *
 * - Your bubbles: sage. The other parent's: white with a hairline border.
 * - The message list is role="log" so new messages are announced politely.
 */

// ARIA indicator
function ARIAGuardianBadge() {
  return (
    <div className="flex items-center gap-1.5 sm:gap-2 px-2 py-1.5 sm:px-3 sm:py-2 bg-cg-amber-subtle border border-border rounded-xl">
      <Shield className="w-3.5 h-3.5 text-cg-amber-dark" aria-hidden="true" />
      <span className="text-sm font-bold text-cg-amber-dark hidden sm:inline">ARIA coaching on</span>
      <span className="text-sm font-bold text-cg-amber-dark sm:hidden">ARIA</span>
    </div>
  );
}

// Message bubble component
function MessageBubble({
  message,
  isOwn,
  showAvatar = true,
  userName,
  onAcknowledge,
  isAcknowledging
}: {
  message: Message;
  isOwn: boolean;
  showAvatar?: boolean;
  userName?: string;
  onAcknowledge?: (messageId: string) => void;
  isAcknowledging?: boolean;
}) {
  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };

  const canAcknowledge = !isOwn && !message.acknowledged_at && message.id && onAcknowledge;

  return (
    <div className={`flex gap-2 sm:gap-3 ${isOwn ? 'flex-row-reverse' : ''}`}>
      {/* Avatar */}
      {showAvatar && (
        <div aria-hidden="true" className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center flex-shrink-0 ${isOwn ? 'bg-[var(--portal-primary)]' : 'bg-muted-foreground'
          }`}>
          <span className="text-xs font-bold text-white">
            {isOwn ? 'You' : (userName?.charAt(0) || 'P')}
          </span>
        </div>
      )}
      {!showAvatar && <div className="w-8 sm:w-9" aria-hidden="true" />}

      {/* Bubble */}
      <div className={`max-w-[80%] sm:max-w-[75%] ${isOwn ? 'items-end' : 'items-start'}`}>
        <div className={`relative group ${isOwn
          ? 'bg-[var(--portal-primary)] text-white px-3 py-2.5 sm:px-4 sm:py-3 rounded-2xl'
          : 'bg-card text-foreground px-3 py-2.5 sm:px-4 sm:py-3 rounded-2xl border border-border'
          }`}>
          <span className="sr-only">{isOwn ? 'You said: ' : `${userName ?? 'The other parent'} said: `}</span>
          {/* ARIA Review Badge */}
          {message.was_flagged && (
            <div className={`flex items-center gap-1.5 mb-2 pb-2 border-b ${isOwn ? 'border-white/20' : 'border-border'
              }`}>
              <Sparkles className={`h-3.5 w-3.5 ${isOwn ? 'text-white' : 'text-cg-amber-dark'}`} aria-hidden="true" />
              <span className={`text-sm ${isOwn ? 'text-white' : 'text-muted-foreground'}`}>
                Reviewed by ARIA
              </span>
            </div>
          )}

          {/* Message Content */}
          <p className="text-base leading-relaxed whitespace-pre-wrap break-words">
            {message.content}
          </p>

          {/* Attachments */}
          {message.attachments && message.attachments.length > 0 && (
            <div className="mt-2 space-y-2">
              {message.attachments.map((attachment) => (
                <div
                  key={attachment.id}
                  className={`rounded-lg overflow-hidden ${isOwn ? 'bg-white/10' : 'bg-muted'
                    }`}
                >
                  {attachment.file_category === 'image' ? (
                    <a
                      href={attachment.storage_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block"
                    >
                      <img
                        src={attachment.storage_url}
                        alt={attachment.file_name}
                        className="max-w-full h-auto rounded-lg cursor-pointer hover:opacity-90 transition-opacity"
                        style={{ maxHeight: '300px' }}
                      />
                    </a>
                  ) : (
                    <a
                      href={attachment.storage_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`flex items-center gap-2 p-2 hover:opacity-80 transition-opacity ${isOwn ? 'text-white' : 'text-foreground'
                        }`}
                    >
                      {attachment.file_category === 'video' ? (
                        <Video className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                      ) : attachment.file_category === 'audio' ? (
                        <Music className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                      ) : (
                        <FileText className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{attachment.file_name}</p>
                        <p className={`text-sm ${isOwn ? 'text-white' : 'text-muted-foreground'}`}>
                          {(attachment.file_size / 1024 / 1024).toFixed(1)} MB
                        </p>
                      </div>
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Original Content (if ARIA modified) */}
          {message.original_content && (
            <details className={`mt-2 pt-2 border-t ${isOwn ? 'border-white/20' : 'border-border'
              }`}>
              <summary className={`text-sm cursor-pointer min-h-11 flex items-center ${isOwn ? 'text-white' : 'text-muted-foreground'
                }`}>
                View original
              </summary>
              <p className={`text-sm mt-1 italic ${isOwn ? 'text-white' : 'text-muted-foreground'
                }`}>
                &ldquo;{message.original_content}&rdquo;
              </p>
            </details>
          )}

          {/* Acknowledge Button - Only for received messages that haven't been acknowledged */}
          {canAcknowledge && (
            <div className="mt-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => onAcknowledge(message.id!)}
                disabled={isAcknowledging}
                className="min-h-11 flex items-center gap-1.5 text-sm font-medium text-[var(--portal-primary)] hover:underline transition-colors disabled:opacity-50"
              >
                <ThumbsUp className="h-4 w-4" aria-hidden="true" />
                {isAcknowledging ? 'Acknowledging…' : 'Acknowledge message'}
              </button>
            </div>
          )}
        </div>

        {/* Timestamp and Status */}
        <div className={`flex items-center gap-1.5 mt-1 text-sm text-muted-foreground ${isOwn ? 'justify-end' : 'justify-start'
          }`}>
          <time dateTime={message.sent_at}>{formatTime(message.sent_at)}</time>
          {isOwn && message.acknowledged_at && (
            <div className="flex items-center gap-1 text-cg-sage-dark">
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="text-sm font-medium">Acknowledged</span>
            </div>
          )}
          {isOwn && !message.acknowledged_at && (
            <>
              <CheckCheck className="h-3.5 w-3.5 text-[var(--portal-primary)]" aria-hidden="true" />
              <span className="sr-only">Sent</span>
            </>
          )}
          {!isOwn && message.acknowledged_at && (
            <div className="flex items-center gap-1 text-cg-sage-dark">
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="text-sm font-medium">Acknowledged</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Empty chat state
function EmptyChatState({ onCompose }: { onCompose: () => void }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8 text-center">
      <div aria-hidden="true" className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-cg-sage-subtle flex items-center justify-center mb-4 sm:mb-6">
        <Shield className="h-8 w-8 sm:h-10 sm:w-10 text-[var(--portal-primary)]" />
      </div>
      <h3 className="text-lg sm:text-xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
        No messages yet
      </h3>
      <p className="text-sm sm:text-base text-muted-foreground font-medium max-w-sm mb-4 sm:mb-6">
        Messages between you and the other parent show up here. ARIA checks each one before it sends and may suggest a calmer way to say it.
      </p>
      <Button onClick={onCompose}>
        <Send className="h-4 w-4" aria-hidden="true" />
        Write the first message
      </Button>
    </div>
  );
}

// Chat header component
function ChatHeader({
  familyFileName,
  agreementTitle,
  familyFileId,
  parentBJoined,
  isCoParentOnline,
  onBack,
  onInitiateCall
}: {
  familyFileName: string;
  agreementTitle: string;
  familyFileId?: string;
  parentBJoined?: boolean;
  isCoParentOnline?: boolean;
  onBack?: () => void;
  onInitiateCall?: (callType: 'video' | 'audio') => void;
}) {
  return (
    <div className="bg-card border-b border-border flex-shrink-0">
      <div className="flex items-center justify-between p-3 sm:p-4 gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          {/* Mobile back button - more prominent */}
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="lg:hidden inline-flex h-11 w-11 items-center justify-center -ml-1 rounded-xl bg-muted hover:bg-[var(--portal-primary)]/10 border border-border transition-colors flex-shrink-0"
              aria-label="Back to conversations"
            >
              <ChevronLeft className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
            </button>
          )}
          {/* Header details (the back button above is the keyboard-reachable way back) */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 text-left">
            <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-cg-sage-subtle flex items-center justify-center flex-shrink-0">
              <Users className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
              {/* Online status indicator */}
              <div className="absolute -bottom-0.5 -right-0.5">
                <OnlineDot isOnline={isCoParentOnline || false} size="sm" />
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-foreground truncate" style={{ fontFamily: 'var(--font-serif)' }}>{familyFileName}</h2>
                {isCoParentOnline ? (
                  <span className="text-sm text-cg-sage-dark font-medium">Online</span>
                ) : (
                  <span className="sr-only">The other parent is offline</span>
                )}
              </div>
              <p className="text-sm text-muted-foreground truncate font-medium">{agreementTitle}</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {/* Call Buttons */}
          {familyFileId && onInitiateCall && (
            <>
              <button
                type="button"
                onClick={() => onInitiateCall('audio')}
                disabled={!parentBJoined}
                aria-label={parentBJoined ? 'Start an audio call' : 'Audio call (available once both parents have joined)'}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${parentBJoined
                  ? 'bg-card border-border hover:border-[var(--portal-primary)] hover:bg-[var(--portal-primary)]/5 cursor-pointer'
                  : 'bg-muted border-border opacity-60 cursor-not-allowed'
                  }`}
                title={parentBJoined ? 'Start an audio call' : 'Both parents must join before calling'}
              >
                <Phone className={`h-5 w-5 ${parentBJoined ? 'text-[var(--portal-primary)]' : 'text-muted-foreground'}`} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onInitiateCall('video')}
                disabled={!parentBJoined}
                aria-label={parentBJoined ? 'Start a video call' : 'Video call (available once both parents have joined)'}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${parentBJoined
                  ? 'bg-card border-border hover:border-[var(--portal-primary)] hover:bg-[var(--portal-primary)]/5 cursor-pointer'
                  : 'bg-muted border-border opacity-60 cursor-not-allowed'
                  }`}
                title={parentBJoined ? 'Start a video call' : 'Both parents must join before calling'}
              >
                <Video className={`h-5 w-5 ${parentBJoined ? 'text-[var(--portal-primary)]' : 'text-muted-foreground'}`} aria-hidden="true" />
              </button>
            </>
          )}
          <ARIAGuardianBadge />
        </div>
      </div>
    </div>
  );
}

// Conversation selector for sidebar
function ConversationSelector({
  familyFilesWithAgreements,
  selectedFamilyFile,
  selectedAgreement,
  onSelectFamilyFile,
  onSelectAgreement,
  isLoading,
  currentUserId,
}: {
  familyFilesWithAgreements: FamilyFileWithAgreements[];
  selectedFamilyFile: FamilyFile | FamilyFileDetail | null;
  selectedAgreement: Agreement | null;
  onSelectFamilyFile: (ff: FamilyFile | FamilyFileDetail) => void;
  onSelectAgreement: (agreement: Agreement, ff?: FamilyFile | FamilyFileDetail) => void;
  isLoading: boolean;
  currentUserId?: string;
}) {
  // Helper to get the other parent's info
  const getCoParentInfo = (ff: FamilyFile | FamilyFileDetail) => {
    const isParentA = ff.parent_a_id === currentUserId;
    const coParentInfo = isParentA ? ff.parent_b_info : ff.parent_a_info;
    const coParentName = coParentInfo?.first_name || 'The other parent';
    const coParentInitial = coParentName.charAt(0).toUpperCase();
    return { coParentName, coParentInitial, coParentInfo };
  };

  // Get active agreement for a family file
  const getActiveAgreement = (agreements: Agreement[]) => {
    return agreements.find(a => a.status === 'approved' || a.status === 'active') || agreements[0];
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12" role="status">
        <div className="flex flex-col items-center gap-3">
          <div aria-hidden="true" className="w-10 h-10 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground font-medium">Loading conversations…</p>
        </div>
      </div>
    );
  }

  if (familyFilesWithAgreements.length === 0) {
    return (
      <div className="text-center py-8 px-4">
        <div aria-hidden="true" className="w-16 h-16 rounded-full bg-[var(--portal-primary)]/10 flex items-center justify-center mx-auto mb-4">
          <Users className="h-8 w-8 text-[var(--portal-primary)]" />
        </div>
        <h3 className="font-semibold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>No conversations yet</h3>
        <p className="text-sm text-muted-foreground mb-4">
          Your conversation with the other parent shows up here once you have a family file.
        </p>
        <Link href="/family-files/new" className={buttonVariants({ size: 'sm' })}>
          Create a family file
        </Link>
      </div>
    );
  }

  return (
    <div className="divide-y divide-border">
      {familyFilesWithAgreements.map((item) => {
        const { coParentName, coParentInitial } = getCoParentInfo(item.familyFile);
        const activeAgreement = getActiveAgreement(item.agreements);
        const isSelected = selectedFamilyFile?.id === item.familyFile.id;
        const hasAgreements = item.agreements.length > 0;

        return (
          <div key={item.familyFile.id}>
            {/* Main conversation thread item - looks like phone messages */}
            <button
              type="button"
              aria-current={isSelected ? 'true' : undefined}
              onClick={() => {
                if (hasAgreements && activeAgreement) {
                  onSelectAgreement(activeAgreement, item.familyFile);
                } else {
                  onSelectFamilyFile(item.familyFile);
                }
              }}
              className={`w-full text-left p-4 transition-colors ${isSelected
                ? 'bg-[var(--portal-primary)]/5'
                : 'hover:bg-muted active:bg-muted'
                }`}
            >
              <div className="flex items-center gap-3">
                {/* Avatar with initial */}
                <div aria-hidden="true" className={`w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 text-lg font-bold ${isSelected
                  ? 'bg-[var(--portal-primary)] text-white'
                  : 'bg-muted text-muted-foreground'
                  }`}>
                  {coParentInitial}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className={`font-semibold truncate ${isSelected ? 'text-[var(--portal-primary)]' : 'text-foreground'}`}>
                      {coParentName}
                    </p>
                    {/* Timestamp placeholder - would show last message time */}
                    <span className="text-sm text-muted-foreground flex-shrink-0">
                      {item.agreements.length > 0 ? (
                        <span className="flex items-center gap-1">
                          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                          {item.agreements.length}
                          <span className="sr-only">{item.agreements.length === 1 ? 'agreement' : 'agreements'}</span>
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground truncate font-medium">
                    {item.familyFile.title}
                  </p>
                  <p className="text-sm text-muted-foreground truncate mt-0.5">
                    {hasAgreements
                      ? `${activeAgreement?.title || 'Agreement'} • ${activeAgreement?.status === 'approved' || activeAgreement?.status === 'active' ? 'Active' : activeAgreement?.status}`
                      : 'No agreements yet. Select to create one.'
                    }
                  </p>
                </div>

                {/* Chevron */}
                <ChevronLeft className="w-5 h-5 text-muted-foreground flex-shrink-0 rotate-180" aria-hidden="true" />
              </div>
            </button>

            {/* Expanded agreements list when selected and multiple agreements */}
            {isSelected && item.agreements.length > 1 && (
              <div className="bg-muted border-t border-border py-2 px-4">
                <p id={`agreements-${item.familyFile.id}`} className="text-sm text-muted-foreground font-medium mb-2 px-2">Choose an agreement</p>
                <div className="space-y-1" role="group" aria-labelledby={`agreements-${item.familyFile.id}`}>
                  {item.agreements.map((agreement) => (
                    <button
                      key={agreement.id}
                      type="button"
                      aria-pressed={selectedAgreement?.id === agreement.id}
                      onClick={() => onSelectAgreement(agreement, item.familyFile)}
                      className={`w-full text-left p-3 rounded-xl transition-colors flex items-center gap-3 ${selectedAgreement?.id === agreement.id
                        ? 'bg-[var(--portal-primary)] text-white'
                        : 'bg-card hover:bg-muted text-foreground border border-border'
                        }`}
                    >
                      <FileText className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate">{agreement.title}</p>
                        <span className={`text-sm ${selectedAgreement?.id === agreement.id ? 'text-white' : 'text-muted-foreground'
                          }`}>
                          {agreement.status === 'approved' || agreement.status === 'active' ? 'Active' : agreement.status}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

          </div>
        );
      })}
    </div>
  );
}



async function fetchFamilyFilesWithAgreements(): Promise<FamilyFileWithAgreements[]> {
  const familyFilesResponse = await familyFilesAPI.list();
  const familyFiles = familyFilesResponse.items || [];
  const filesWithAgreements: FamilyFileWithAgreements[] = [];
  for (const ff of familyFiles) {
    try {
      const agreementsResponse = await agreementsAPI.listForFamilyFile(ff.id);
      filesWithAgreements.push({ familyFile: ff, agreements: agreementsResponse.items || [] });
    } catch (err) {
      console.error(`Failed to load agreements for family file ${ff.id}:`, err);
      filesWithAgreements.push({ familyFile: ff, agreements: [] });
    }
  }
  return filesWithAgreements;
}

/** Fetch by family file so messages sent from mobile (no agreement_id) are included, then mark them read. */
async function fetchConversation(familyFileId: string | undefined, agreementId?: string | null): Promise<Message[]> {
  const data = familyFileId
    ? await messagesAPI.listByFamilyFile(familyFileId)
    : agreementId
      ? await messagesAPI.listByAgreement(agreementId)
      : [];
  if (familyFileId) {
    try {
      await messagesAPI.markAsRead(familyFileId);
    } catch {
      // Not marking as read is harmless; the list still shows.
    }
  }
  return data;
}

interface ReplySuggestionPayload {
  message_id?: string;
  suggestions?: unknown;
}

// Parent ↔ Child messaging shortcut — shows a quick-link to the kids inbox
// with a summary of unread messages from children. This is visually distinct
// from the conversations with the other parent below.
function ChildThreadsShortcut() {
  const [threads, setThreads] = useState<ParentChildThreadSummary[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await familyMessagingAPI.listThreads();
        if (!cancelled) setThreads(data.items || []);
      } catch {
        // Silent: this is a shortcut, not a critical surface.
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const totalUnread = threads.reduce((sum, t) => sum + (t.unread_count || 0), 0);
  // Hide the shortcut entirely if there are no children on any family file.
  if (loaded && threads.length === 0) return null;

  return (
    <div className="border-b-2 border-border">
      <Link
        href="/messages/child"
        className="flex items-center gap-3 p-4 hover:bg-[var(--portal-primary)]/5 transition-colors"
      >
        <div className="relative w-12 h-12 rounded-full bg-cg-amber-subtle flex items-center justify-center flex-shrink-0">
          <Heart className="h-5 w-5 text-cg-amber-dark" aria-hidden="true" />
          {totalUnread > 0 && (
            <span aria-hidden="true" className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1.5 rounded-full bg-cg-error text-white text-xs font-bold flex items-center justify-center">
              {totalUnread > 99 ? '99+' : totalUnread}
            </span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-foreground truncate">Messages with your kids</p>
          <p className="text-sm text-muted-foreground truncate mt-0.5">
            {threads.length} {threads.length === 1 ? 'child thread' : 'child threads'}
            {totalUnread > 0 ? ` · ${totalUnread} unread` : ''}
          </p>
        </div>
        <ChevronLeft className="w-5 h-5 text-muted-foreground flex-shrink-0 rotate-180" aria-hidden="true" />
      </Link>
    </div>
  );
}

function MessagesContent() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const agreementIdParam = searchParams.get('agreement');
  const familyFileIdParam = searchParams.get('family_file_id') || searchParams.get('familyFileId');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [familyFilesWithAgreements, setFamilyFilesWithAgreements] = useState<FamilyFileWithAgreements[]>([]);
  const [selectedFamilyFile, setSelectedFamilyFile] = useState<FamilyFile | FamilyFileDetail | null>(null);
  const [selectedAgreement, setSelectedAgreement] = useState<Agreement | null>(null);
  // A conversation is per family file; an agreement is optional context.
  const [conversationOpen, setConversationOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoadingFamilyFiles, setIsLoadingFamilyFiles] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCompose, setShowCompose] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [isStartingCall, setIsStartingCall] = useState(false);
  const [acknowledgingMessageId, setAcknowledgingMessageId] = useState<string | null>(null);
  const [showDisclaimer, setShowDisclaimer] = useState(true);
  // ARIA v2: reply suggestions keyed by message_id, and compose pre-fill
  const [replySuggestions, setReplySuggestions] = useState<Record<string, string[]>>({});
  const [composePreFill, setComposePreFill] = useState<string | undefined>(undefined);
  const ariaMode = 'standard' as const;

  const handleAcceptDisclaimer = () => {
    setShowDisclaimer(false);
  };

  // Handle new message from Supabase Realtime
  const handleNewMessage = useCallback((message: Message) => {
    // Only add if not already in messages and not from current user
    if (message.sender_id !== user?.id) {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) {
          return prev;
        }
        return [...prev, message];
      });
    }
  }, [user?.id]);

  // ARIA v2: handle incoming reply suggestion WebSocket events
  const handleARIAReplySuggestions = useCallback((payload: ReplySuggestionPayload) => {
    const messageId = payload?.message_id;
    const suggestions = payload?.suggestions;
    if (messageId && Array.isArray(suggestions)) {
      setReplySuggestions((prev) => ({
        ...prev,
        [messageId]: suggestions.filter((s): s is string => typeof s === 'string'),
      }));
    }
  }, []);

  // Handle message read receipt updates
  const handleMessageRead = useCallback((messageId: string, readAt: string) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId ? { ...msg, read_at: readAt } : msg
      )
    );
  }, []);

  // Handle message acknowledgment updates
  const handleMessageAcknowledged = useCallback((messageId: string, acknowledgedAt: string) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId ? { ...msg, acknowledged_at: acknowledgedAt } : msg
      )
    );
  }, []);

  // Supabase Realtime hooks
  useRealtimeMessages({
    familyFileId: selectedFamilyFile?.id || null,
    agreementId: selectedAgreement?.id || null,
    onNewMessage: handleNewMessage,
    onMessageRead: handleMessageRead,
    onMessageAcknowledged: handleMessageAcknowledged,
  });

  const { isPartnerTyping, handleTyping, stopTyping } = useRealtimeTyping({
    familyFileId: selectedFamilyFile?.id || null,
    agreementId: selectedAgreement?.id || null,
  });

  const { isUserOnline } = useRealtimePresence({
    familyFileId: selectedFamilyFile?.id || null,
  });

  // Scroll to bottom when messages change
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  // Open one agreement's conversation. Only called from handlers and promise callbacks.
  const openAgreement = useCallback((agreement: Agreement | null, familyFile: FamilyFile | FamilyFileDetail | null) => {
    if (familyFile) {
      setSelectedFamilyFile(familyFile);
    }
    setSelectedAgreement(agreement);
    setConversationOpen(true);
    setShowCompose(false);
    setShowSidebar(false); // Hide sidebar on mobile when selecting
    setIsLoadingMessages(true);
    setError(null);
    fetchConversation(familyFile?.id, agreement?.id)
      .then(setMessages)
      .catch((err: unknown) => {
        console.error('Failed to load messages:', err);
        setError("We couldn't load your messages. Check your connection and try again.");
      })
      .finally(() => setIsLoadingMessages(false));
  }, []);

  // Load family files once (and again if the ?agreement= link changes), then open
  // the linked agreement, or the first family file that has one.
  useEffect(() => {
    let alive = true;
    fetchFamilyFilesWithAgreements()
      .then((filesWithAgreements) => {
        if (!alive) return;
        setFamilyFilesWithAgreements(filesWithAgreements);
        if (filesWithAgreements.length === 0) return;

        // Links from notifications and push open a family's conversation.
        if (familyFileIdParam) {
          const item = filesWithAgreements.find(f => f.familyFile.id === familyFileIdParam);
          if (item) {
            openAgreement(item.agreements[0] ?? null, item.familyFile);
            return;
          }
        }

        if (agreementIdParam) {
          for (const item of filesWithAgreements) {
            const agreement = item.agreements.find(a => a.id === agreementIdParam);
            if (agreement) {
              openAgreement(agreement, item.familyFile);
              return;
            }
          }
        }

        const firstWithAgreements = filesWithAgreements.find(f => f.agreements.length > 0);
        if (firstWithAgreements) {
          openAgreement(firstWithAgreements.agreements[0], firstWithAgreements.familyFile);
        } else {
          openAgreement(null, filesWithAgreements[0].familyFile);
        }
      })
      .catch((err: unknown) => {
        console.error('Failed to load family files:', err);
        if (alive) setError("We couldn't load your conversations. Check your connection and try again.");
      })
      .finally(() => {
        if (alive) setIsLoadingFamilyFiles(false);
      });
    return () => {
      alive = false;
    };
  }, [agreementIdParam, familyFileIdParam, openAgreement]);

  // A family with no agreement still has a conversation with the co-parent.
  const handleSelectFamilyFile = (familyFile: FamilyFile | FamilyFileDetail) => {
    openAgreement(null, familyFile);
  };

  const handleSelectAgreement = (agreement: Agreement, familyFile?: FamilyFile | FamilyFileDetail) => {
    openAgreement(agreement, familyFile || selectedFamilyFile);
  };

  const handleMessageSent = (newMessage?: Message) => {
    setShowCompose(false);
    setComposePreFill(undefined);
    if (newMessage) {
      // Optimistically add the message to the list
      setMessages((prev) => {
        if (prev.some(m => m.id === newMessage.id)) return prev;
        return [...prev, newMessage];
      });
      // Optionally scroll to bottom
      setTimeout(() => {
        if (messagesEndRef.current) {
          messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
        }
      }, 100);
    } else if (conversationOpen) {
      fetchConversation(selectedFamilyFile?.id, selectedAgreement?.id)
        .then(setMessages)
        .catch(() => setError("We couldn't refresh your messages. Check your connection and try again."));
    }
  };

  const getOtherParentId = () => {
    if (!selectedFamilyFile || !user) return '';
    if (selectedFamilyFile.parent_a_id === user.id) {
      return selectedFamilyFile.parent_b_id || '';
    } else {
      return selectedFamilyFile.parent_a_id;
    }
  };

  const handleInitiateCall = async (callType: 'video' | 'audio') => {
    if (!selectedFamilyFile?.id) {
      setError('Choose a conversation first, then start the call.');
      return;
    }

    // Check if both parents have joined
    const familyFileDetail = selectedFamilyFile as FamilyFileDetail;
    if (!familyFileDetail.parent_b_id || !familyFileDetail.parent_b_joined_at) {
      setError('Calls open once both parents have joined the family file. Until then, you can send messages.');
      return;
    }

    // Navigate directly to call page — ARIA is always enabled
    setIsStartingCall(true);
    try {
      router.push(
        `/messages/call?family_file_id=${selectedFamilyFile.id}&call_type=${callType}&aria_sensitivity=balanced`
      );
    } catch (error) {
      console.error('Failed to initiate call:', error);
      setError("We couldn't start the call. Try again in a moment.");
      setIsStartingCall(false);
    }
  };

  const getOtherParentName = () => {
    if (!selectedFamilyFile || !user) return 'The other parent';
    if (selectedFamilyFile.parent_a_id === user.id) {
      const info = selectedFamilyFile.parent_b_info;
      return info?.first_name ? `${info.first_name} ${info.last_name || ''}`.trim() : 'The other parent';
    } else {
      const info = selectedFamilyFile.parent_a_info;
      return info?.first_name ? `${info.first_name} ${info.last_name || ''}`.trim() : 'The other parent';
    }
  };

  const handleAcknowledgeMessage = async (messageId: string) => {
    try {
      setAcknowledgingMessageId(messageId);
      const updatedMessage = await messagesAPI.acknowledge(messageId);

      // Update the message in state
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId
            ? { ...msg, acknowledged_at: updatedMessage.acknowledged_at }
            : msg
        )
      );
    } catch (err: unknown) {
      console.error('Failed to acknowledge message:', err);
      setError("We couldn't acknowledge this message. Try again in a moment.");
    } finally {
      setAcknowledgingMessageId(null);
    }
  };

  return (
    <div className="h-[100dvh] bg-background flex flex-col overflow-hidden">
      <Navigation />

      <div className="flex-1 max-w-7xl mx-auto w-full overflow-hidden">
        {/* Height: fills remaining space after nav, minus bottom nav on mobile */}
        <div className="flex h-full pb-[5rem] lg:pb-0">
          {/* Sidebar - Conversations */}
          <aside aria-label="Conversations" className={`
            ${showSidebar ? 'flex' : 'hidden lg:flex'}
            w-full lg:w-80 flex-col border-r border-border bg-card
            absolute top-0 left-0 right-0 bottom-20 lg:relative lg:inset-auto lg:bottom-auto z-20 lg:z-auto
          `}>
            {/* Sidebar Header */}
            <div className="p-4 border-b border-border bg-card">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => router.back()}
                  className="inline-flex h-11 w-11 items-center justify-center -ml-2 rounded-xl hover:bg-[var(--portal-primary)]/10 transition-colors flex-shrink-0"
                  aria-label="Go back"
                >
                  <ArrowLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                </button>
                <div className="flex items-center gap-2 flex-1">
                  <MessageSquare className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
                  <h1 className="text-xl font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                    Messages
                  </h1>
                </div>
              </div>
            </div>

            {/* Conversations List */}
            <div className="flex-1 overflow-y-auto">
              <ChildThreadsShortcut />
              <ConversationSelector
                familyFilesWithAgreements={familyFilesWithAgreements}
                selectedFamilyFile={selectedFamilyFile}
                selectedAgreement={selectedAgreement}
                onSelectFamilyFile={handleSelectFamilyFile}
                onSelectAgreement={handleSelectAgreement}
                isLoading={isLoadingFamilyFiles}
                currentUserId={user?.id}
              />
            </div>
          </aside>

          {/* Main Chat Area */}
          <main className={`
            ${!showSidebar || conversationOpen ? 'flex' : 'hidden lg:flex'}
            flex-1 flex flex-col bg-background overflow-hidden
          `}>
            {!conversationOpen ? (
              /* No Agreement Selected */
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div aria-hidden="true" className="w-24 h-24 rounded-full bg-[var(--portal-primary)]/10 flex items-center justify-center mb-6">
                  <Shield className="h-12 w-12 text-[var(--portal-primary)]" />
                </div>
                <h2 className="text-2xl font-semibold text-foreground mb-3" style={{ fontFamily: 'var(--font-serif)' }}>
                  Messages
                </h2>
                {error && (
                  <p role="alert" className="text-cg-error-dark max-w-md mb-4">{error}</p>
                )}
                <p className="text-muted-foreground max-w-md mb-2">
                  Talk with the other parent here. ARIA checks each message and may suggest a calmer way to say it.
                </p>
                <p className="text-sm text-muted-foreground max-w-md mb-6">
                  Choose a family file and agreement to see your conversation.
                </p>
                <Button onClick={() => setShowSidebar(true)} className="lg:hidden">
                  Choose a conversation
                </Button>
              </div>
            ) : (
              /* Chat View */
              <>
                {/* Chat Header */}
                <ChatHeader
                  familyFileName={selectedFamilyFile?.title || 'Family'}
                  agreementTitle={selectedAgreement?.title || 'Conversation with your co-parent'}
                  familyFileId={selectedFamilyFile?.id}
                  parentBJoined={!!(selectedFamilyFile as FamilyFileDetail)?.parent_b_joined_at}
                  isCoParentOnline={isUserOnline(getOtherParentId())}
                  onBack={() => setShowSidebar(true)}
                  onInitiateCall={handleInitiateCall}
                />

                {error && (
                  <div role="alert" className="mx-3 mt-3 sm:mx-4 flex items-center gap-2 p-3 rounded-xl bg-cg-error-subtle border border-cg-error/20">
                    <AlertTriangle className="h-4 w-4 text-cg-error flex-shrink-0" aria-hidden="true" />
                    <p className="flex-1 text-sm text-cg-error-dark">{error}</p>
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      aria-label="Dismiss error"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-cg-error hover:bg-card/60"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {/* Messages Area: role="log" announces new messages politely */}
                <div
                  className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 sm:space-y-4"
                  role="log"
                  aria-live="polite"
                  aria-relevant="additions"
                  aria-label={`Messages with ${getOtherParentName()}`}
                  aria-busy={isLoadingMessages}
                >
                  {isLoadingMessages ? (
                    <div className="flex items-center justify-center h-full">
                      <div aria-hidden="true" className="w-10 h-10 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin" />
                      <span className="sr-only">Loading messages…</span>
                    </div>
                  ) : messages.length === 0 ? (
                    <EmptyChatState onCompose={() => setShowCompose(true)} />
                  ) : (
                    <>
                      {/* ARIA Welcome Message */}
                      <div className="flex justify-center mb-4 sm:mb-6">
                        <div className="bg-cg-amber-subtle border border-border rounded-2xl px-3 py-3 sm:px-5 sm:py-4 flex items-center gap-2 sm:gap-3 max-w-md">
                          <Sparkles className="h-5 w-5 text-cg-amber-dark flex-shrink-0" aria-hidden="true" />
                          <p className="text-sm font-bold text-foreground leading-relaxed">
                            ARIA checks messages in this conversation and may suggest calmer wording.
                          </p>
                        </div>
                      </div>

                      {/* Messages */}
                      {messages.map((message, index) => {
                        const isOwn = message.sender_id === user?.id;
                        const prevMessage = index > 0 ? messages[index - 1] : null;
                        const showAvatar = !prevMessage || prevMessage.sender_id !== message.sender_id;

                        return (
                          <div key={message.id}>
                            <MessageBubble
                              message={message}
                              isOwn={isOwn}
                              showAvatar={showAvatar}
                              userName={isOwn ? undefined : getOtherParentName()}
                              onAcknowledge={handleAcknowledgeMessage}
                              isAcknowledging={acknowledgingMessageId === message.id}
                            />
                            {/* ARIA v2: Reply suggestions for incoming messages */}
                            {!isOwn && message.id && replySuggestions[message.id] && (
                              <ARIAReplySuggestion
                                messageId={message.id}
                                suggestions={replySuggestions[message.id!]}
                                onUse={(suggestion) => {
                                  setComposePreFill(suggestion);
                                  setShowCompose(true);
                                }}
                              />
                            )}
                          </div>
                        );
                      })}

                      {/* Typing Indicator */}
                      {isPartnerTyping && (
                        <div className="flex gap-3">
                          <div aria-hidden="true" className="w-8 h-8 rounded-full bg-cg-slate flex items-center justify-center flex-shrink-0">
                            <span className="text-xs font-medium text-white">{getOtherParentName().charAt(0)}</span>
                          </div>
                          <div className="chat-bubble-other">
                            <span className="sr-only">{getOtherParentName()} is typing…</span>
                            <div className="flex items-center gap-1" aria-hidden="true">
                              <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                              <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                              <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                            </div>
                          </div>
                        </div>
                      )}

                      <div ref={messagesEndRef} />
                    </>
                  )}
                </div>

                {/* Compose Area */}
                {showCompose ? (
                  <div className="border-t border-border p-3 sm:p-4 bg-card shrink-0 min-h-0 max-h-[45vh] overflow-y-auto">
                    {getOtherParentId() ? (
                      <MessageCompose
                        key={composePreFill ?? 'compose'}
                        initialMessage={composePreFill}
                        caseId={selectedAgreement?.case_id || undefined}
                        familyFileId={selectedFamilyFile?.id}
                        agreementId={selectedAgreement?.id}
                        recipientId={getOtherParentId()}
                        onMessageSent={handleMessageSent}
                        ariaEnabled={true}
                        ariaMode={ariaMode}
                        onTyping={handleTyping}
                        onStopTyping={stopTyping}
                      />
                    ) : (
                      <div className="bg-cg-amber-subtle border border-border rounded-2xl p-3 sm:p-4 flex items-center gap-2 sm:gap-3">
                        <AlertTriangle className="h-5 w-5 text-cg-amber-dark flex-shrink-0" aria-hidden="true" />
                        <div>
                          <p className="font-bold text-foreground text-sm sm:text-base">Waiting for the other parent</p>
                          <p className="text-sm text-muted-foreground font-medium">
                            The other parent needs to join before you can exchange messages.
                          </p>
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowCompose(false);
                        setComposePreFill(undefined);
                      }}
                      className="mt-3 min-h-11 text-sm text-muted-foreground hover:text-foreground font-medium transition-colors"
                    >
                      Close message box
                    </button>
                  </div>
                ) : (
                  /* Quick Compose Button */
                  <div className="border-t border-border p-3 sm:p-4 bg-card flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowCompose(true)}
                      disabled={!getOtherParentId()}
                      className={`w-full flex items-center gap-2 sm:gap-3 p-3 sm:p-3.5 rounded-xl border transition-colors ${getOtherParentId()
                        ? 'border-border hover:border-[var(--portal-primary)] hover:bg-[var(--portal-primary)]/5 cursor-pointer'
                        : 'border-border bg-muted cursor-not-allowed opacity-60'
                        }`}
                    >
                      <span aria-hidden="true" className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-cg-sage-subtle flex items-center justify-center">
                        <Send className="h-4 w-4 text-[var(--portal-primary)]" />
                      </span>
                      <span className="text-sm sm:text-base text-muted-foreground font-medium">
                        {getOtherParentId() ? 'Write a message' : 'Waiting for the other parent to join'}
                      </span>
                    </button>
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      </div>

      {/* Welcome Disclaimer Modal */}
      <WelcomeDisclaimer open={showDisclaimer} onAccept={handleAcceptDisclaimer} />
    </div>
  );
}

export default function MessagesPage() {
  return (
    <ProtectedRoute>
      <MessagesContent />
    </ProtectedRoute>
  );
}
