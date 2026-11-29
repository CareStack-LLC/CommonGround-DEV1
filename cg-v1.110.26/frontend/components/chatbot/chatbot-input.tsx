"use client";

import { useState, useRef, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Send } from "lucide-react";

interface ChatbotInputProps {
  onSend: (message: string) => void;
  disabled?: boolean;
}

export function ChatbotInput({ onSend, disabled }: ChatbotInputProps) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleSend = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setValue("");
    // Reset textarea height
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInput = () => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 100) + "px";
    }
  };

  return (
    <div className="flex items-end gap-2 border-t border-border bg-card px-3 py-2">
      <label htmlFor="chatbot-input" className="sr-only">Message Aria</label>
      <textarea
        id="chatbot-input"
        ref={textareaRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onInput={handleInput}
        placeholder="Ask a question"
        disabled={disabled}
        rows={1}
        className="flex-1 min-h-11 py-2.5 resize-none border-0 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50 max-h-[100px]"
      />
      <Button aria-label="Send message"
        size="icon"
        onClick={handleSend}
        disabled={disabled || !value.trim()}
        className="shrink-0 rounded-full bg-cg-sage hover:bg-cg-sage-dark text-white"
      >
        <Send className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
