"use client";

import { useEffect, useRef } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChatbotMessage } from "./chatbot-message";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
}

interface ChatbotMessageListProps {
  messages: ChatMessage[];
  isLoading: boolean;
}

export function ChatbotMessageList({ messages, isLoading }: ChatbotMessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  return (
    <ScrollArea className="flex-1 px-0 py-3 bg-background">
      {/* role="log" announces new replies politely without re-reading the history */}
      <div className="flex flex-col gap-1" role="log" aria-live="polite" aria-relevant="additions" aria-label="Chat messages">
        {messages.map((msg) => (
          <ChatbotMessage key={msg.id} role={msg.role} content={msg.content} />
        ))}
        {isLoading && (
          <div className="flex justify-start px-4 py-1.5">
            <div className="bg-muted rounded-2xl rounded-bl-md px-4 py-3">
              <span className="sr-only">Aria is typing…</span>
              <div className="flex gap-1.5" aria-hidden="true">
                <span className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce [animation-delay:0ms]" />
                <span className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce [animation-delay:150ms]" />
                <span className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce [animation-delay:300ms]" />
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>
    </ScrollArea>
  );
}
