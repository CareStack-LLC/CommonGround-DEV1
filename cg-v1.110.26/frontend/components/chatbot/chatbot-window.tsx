"use client";

import { useEffect, useRef } from "react";
import { X, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChatbotMessageList, type ChatMessage } from "./chatbot-message-list";
import { ChatbotInput } from "./chatbot-input";
import { ChatbotVisitorForm } from "./chatbot-visitor-form";

interface ChatbotWindowProps {
  messages: ChatMessage[];
  isLoading: boolean;
  showVisitorForm: boolean;
  sessionEnded: boolean;
  onSend: (message: string) => void;
  onClose: () => void;
  onVisitorSubmit: (info: { name: string; email: string; phone?: string }) => void;
  onVisitorSkip: () => void;
  onEscalate: () => void;
}

/**
 * Floating help chat. It's a non-modal dialog: the page behind stays usable,
 * so there's no focus trap, but it is labelled, takes focus when it opens and
 * closes on Escape.
 */
export function ChatbotWindow({
  messages,
  isLoading,
  showVisitorForm,
  sessionEnded,
  onSend,
  onClose,
  onVisitorSubmit,
  onVisitorSkip,
  onEscalate,
}: ChatbotWindowProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby="chatbot-title"
      aria-describedby="chatbot-subtitle"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      className="fixed z-[40] flex flex-col bottom-24 left-3 right-3 h-[70vh] max-h-[520px] sm:right-auto sm:left-5 sm:w-[380px] sm:h-[520px] rounded-2xl bg-card border border-border shadow-[var(--portal-shadow-xl)] overflow-hidden outline-none animate-in fade-in slide-in-from-bottom-4 duration-300"
    >
      {/* Header */}
      <div className="flex items-center justify-between bg-cg-sage px-4 py-2 text-white shrink-0 rounded-t-2xl">
        <div>
          <h2 id="chatbot-title" className="font-semibold text-base">Aria</h2>
          <p id="chatbot-subtitle" className="text-sm text-white">CommonGround help chat</p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={onEscalate}
            aria-label="Email our team instead"
            className="text-white hover:text-white hover:bg-white/20"
            title="Email our team instead"
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button aria-label="Close chat"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="text-white hover:text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Messages */}
      <ChatbotMessageList messages={messages} isLoading={isLoading} />

      {/* Visitor form (inline) */}
      {showVisitorForm && (
        <ChatbotVisitorForm onSubmit={onVisitorSubmit} onSkip={onVisitorSkip} />
      )}

      {/* Input */}
      {sessionEnded ? (
        <div className="border-t border-border px-4 py-3 text-center bg-card" role="status">
          <p className="text-sm text-muted-foreground">
            We sent this chat to our team. They&apos;ll reply by email.
          </p>
        </div>
      ) : (
        <ChatbotInput onSend={onSend} disabled={isLoading} />
      )}
    </div>
  );
}
