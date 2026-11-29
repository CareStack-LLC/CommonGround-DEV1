"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

interface ChatbotVisitorFormProps {
  onSubmit: (info: { name: string; email: string; phone?: string }) => void;
  onSkip: () => void;
}

const fieldClass =
  "h-11 text-base px-3 rounded-md border border-border bg-card text-foreground placeholder:text-muted-foreground outline-none focus:border-cg-sage focus:ring-1 focus:ring-cg-sage";
const labelClass = "text-sm font-medium text-foreground";

export function ChatbotVisitorForm({ onSubmit, onSkip }: ChatbotVisitorFormProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    onSubmit({ name: name.trim(), email: email.trim(), phone: phone.trim() || undefined });
  };

  return (
    <div className="mx-4 my-2 rounded-xl border border-border bg-muted p-3.5">
      <p id="chatbot-visitor-help" className="text-sm text-muted-foreground mb-2.5">
        Share your details so our team can follow up if needed.
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-2" aria-describedby="chatbot-visitor-help">
        <label htmlFor="chatbot-visitor-name" className={labelClass}>Your name</label>
        <input
          id="chatbot-visitor-name"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={fieldClass}
          required
        />
        <label htmlFor="chatbot-visitor-email" className={labelClass}>Email address</label>
        <input
          id="chatbot-visitor-email"
          autoComplete="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={fieldClass}
          required
        />
        <label htmlFor="chatbot-visitor-phone" className={labelClass}>
          Phone <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <input
          id="chatbot-visitor-phone"
          autoComplete="tel"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className={fieldClass}
        />
        <div className="flex gap-2 mt-1">
          <Button
            type="submit"
            size="sm"
            className="flex-1 min-h-11 bg-cg-sage hover:bg-cg-sage-dark text-white"
          >
            Start chat
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onSkip}
            className="min-h-11 text-muted-foreground hover:text-foreground"
          >
            Skip and chat
          </Button>
        </div>
      </form>
    </div>
  );
}
