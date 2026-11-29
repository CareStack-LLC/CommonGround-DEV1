"use client";

import { MessageCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface ChatbotBubbleProps {
  isOpen: boolean;
  onClick: () => void;
}

export function ChatbotBubble({ isOpen, onClick }: ChatbotBubbleProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={isOpen ? "Close help chat" : "Open help chat"}
      aria-expanded={isOpen}
      className={cn(
        "fixed bottom-5 left-5 z-[40] flex h-14 w-14 items-center justify-center rounded-full shadow-[var(--portal-shadow-md)] transition-colors duration-300",
        "bg-cg-sage text-white hover:bg-cg-sage-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2",
        isOpen && "hidden"
      )}
    >
      {isOpen ? (
        <X className="h-6 w-6" aria-hidden="true" />
      ) : (
        <MessageCircle className="h-6 w-6" aria-hidden="true" />
      )}
    </button>
  );
}
