"use client";

import { useState, useEffect, useRef } from "react";
import { useParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Loader2, Send, CheckCircle, AlertCircle, MessageSquare, FileText } from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface IntakeAccess {
  session_id: string;
  session_number: string;
  professional_name: string;
  professional_role: string;
  target_forms: string[];
  status: string;
  is_accessible: boolean;
  case_name?: string;
  children_names?: string[];
  message?: string;
}

interface Message {
  role: "assistant" | "user";
  content: string;
  timestamp: string;
}

export default function IntakePage() {
  const params = useParams();
  const token = params.token as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessInfo, setAccessInfo] = useState<IntakeAccess | null>(null);
  const [started, setStarted] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [sending, setSending] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    const validateAccess = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/v1/intake/access/${token}`);
        const data = await response.json();

        if (!response.ok) {
          setError(data.detail || "This intake link doesn't work. Ask the professional who sent it for a new link.");
          return;
        }

        setAccessInfo(data);

        if (!data.is_accessible) {
          setError(data.message || "This intake isn't open right now. Ask the professional who sent it for a new link.");
        }
      } catch {
        setError("We couldn't open this intake link. Check your connection and refresh the page.");
      } finally {
        setLoading(false);
      }
    };
    void validateAccess();
  }, [token]);

  const startIntake = async () => {
    if (!accessInfo) return;

    setLoading(true);
    try {
      const response = await fetch(`${API_BASE}/api/v1/intake/access/${token}/start`, {
        method: "POST",
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.detail || "We couldn't start your intake. Refresh the page and try again.");
        return;
      }

      setMessages([{
        role: "assistant",
        content: data.response,
        timestamp: new Date().toISOString()
      }]);
      setStarted(true);
    } catch {
      setError("We couldn't start your intake. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const sendMessage = async () => {
    if (!inputValue.trim() || !accessInfo || sending) return;
    setError(null);

    const userMessage: Message = {
      role: "user",
      content: inputValue.trim(),
      timestamp: new Date().toISOString()
    };

    setMessages(prev => [...prev, userMessage]);
    setInputValue("");
    setSending(true);

    try {
      const response = await fetch(`${API_BASE}/api/v1/intake/access/${token}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: userMessage.content }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.detail || "We couldn't send your answer. Try sending it again.");
        return;
      }

      setMessages(prev => [...prev, {
        role: "assistant",
        content: data.response,
        timestamp: new Date().toISOString()
      }]);

      if (data.is_complete) {
        setIsComplete(true);
      }
    } catch {
      setError("We couldn't send your answer. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const viewSummary = async () => {
    if (!accessInfo) return;

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE}/api/v1/intake/access/${token}/summary`);
      const data = await response.json();

      if (response.ok) {
        setSummary(data.aria_summary);
      } else {
        setError("We couldn't load your summary. Try again in a moment.");
      }
    } catch {
      setError("We couldn't load your summary. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const confirmIntake = async () => {
    if (!accessInfo) return;

    setConfirming(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE}/api/v1/intake/access/${token}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      const data = await response.json();

      if (response.ok) {
        setConfirmed(true);
      } else {
        setError(data.detail || "We couldn't submit your intake. Try again in a moment.");
      }
    } catch {
      setError("We couldn't submit your intake. Check your connection and try again.");
    } finally {
      setConfirming(false);
    }
  };

  if (loading && !started) {
    return (
      <div role="status" className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-cg-slate" aria-hidden="true" />
          <p className="mt-2 text-muted-foreground">Loading your intake…</p>
        </div>
      </div>
    );
  }

  if (error && !accessInfo?.is_accessible) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full">
          <CardContent className="pt-6 text-center">
            <AlertCircle className="h-12 w-12 text-cg-error mx-auto mb-4" aria-hidden="true" />
            <h1 className="text-xl font-semibold text-foreground mb-2">This intake isn&apos;t available</h1>
            <p role="alert" className="text-muted-foreground">{error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (confirmed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full">
          <CardContent className="pt-6 text-center">
            <CheckCircle className="h-16 w-16 text-cg-sage mx-auto mb-4" aria-hidden="true" />
            <h1 className="text-2xl font-semibold text-foreground mb-2">Intake sent</h1>
            <p className="text-muted-foreground mb-4">
              Thank you. Your answers were sent to {accessInfo?.professional_name} for review.
            </p>
            <p className="text-sm text-muted-foreground">
              You can close this window now.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!started && accessInfo?.is_accessible) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-lg w-full">
          <CardHeader className="text-center">
            <div className="mx-auto mb-4 h-16 w-16 rounded-full bg-cg-slate-subtle flex items-center justify-center">
              <MessageSquare className="h-8 w-8 text-cg-slate" aria-hidden="true" />
            </div>
            <CardTitle className="text-2xl">Legal intake</CardTitle>
            <CardDescription>
              {accessInfo.professional_name} has requested your information
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="bg-background rounded-lg p-4 space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">From:</span>
                <span className="font-medium">{accessInfo.professional_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Role:</span>
                <span>{accessInfo.professional_role}</span>
              </div>
              {accessInfo.case_name && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Case:</span>
                  <span>{accessInfo.case_name}</span>
                </div>
              )}
              <div className="flex justify-between items-start">
                <span className="text-muted-foreground">Forms:</span>
                <div className="flex flex-wrap gap-1 justify-end">
                  {accessInfo.target_forms.map((form) => (
                    <Badge key={form} variant="outline">{form}</Badge>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-cg-slate-subtle rounded-lg p-4">
              <h3 className="font-medium text-foreground mb-2">How this works</h3>
              <ul className="text-sm text-cg-slate-dark space-y-1 list-disc pl-5">
                <li>You&apos;ll have a conversation with ARIA, an AI assistant</li>
                <li>Answer questions in your own words, with no forms to fill out</li>
                <li>Your answers will be organized for {accessInfo.professional_name}</li>
                <li>You&apos;ll review a summary before submitting</li>
              </ul>
            </div>

            <div className="bg-cg-amber-subtle rounded-lg p-4">
              <p className="text-sm text-cg-amber-dark">
                <strong>Note:</strong> ARIA is an AI assistant that gathers information. It cannot and will not give legal advice. All your answers go directly to {accessInfo.professional_name}.
              </p>
            </div>

            <Button onClick={startIntake} className="w-full" size="lg">
              Start intake
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Summary view
  if (summary !== null) {
    return (
      <div className="min-h-screen bg-background py-8 px-4">
        <div className="max-w-2xl mx-auto">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" aria-hidden="true" />
                Review your information
              </CardTitle>
              <CardDescription>
                Check this summary of your intake conversation before you submit it.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="bg-background rounded-lg p-4 whitespace-pre-wrap text-sm">
                {summary || "ARIA is still writing your summary…"}
              </div>

              <div className="bg-cg-amber-subtle rounded-lg p-4">
                <p className="text-sm text-cg-amber-dark">
                  By confirming, you attest that the information above is accurate to the best of your knowledge.
                </p>
              </div>

              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={() => setSummary(null)}
                  className="flex-1"
                >
                  Back to conversation
                </Button>
                <Button
                  onClick={confirmIntake}
                  disabled={confirming}
                  className="flex-1"
                >
                  {confirming ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                      Submitting intake…
                    </>
                  ) : (
                    "Confirm and submit intake"
                  )}
                </Button>
              </div>
              {error && (
                <p role="alert" className="text-sm text-cg-error">{error}</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // Chat interface
  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <header className="bg-card border-b border-border px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="font-semibold text-foreground">ARIA paralegal</h1>
            <p className="text-sm text-muted-foreground">
              Intake for {accessInfo?.professional_name}
            </p>
          </div>
          <Badge variant="outline">{accessInfo?.session_number}</Badge>
        </div>
      </header>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-6" aria-live="polite">
        <div className="max-w-3xl mx-auto space-y-4">
          {messages.map((message, index) => (
            <div
              key={index}
              className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-lg px-4 py-3 ${message.role === "user"
                    ? "bg-cg-slate text-white"
                    : "bg-card border border-border"
                  }`}
              >
                <p className="whitespace-pre-wrap">{message.content}</p>
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex justify-start">
              <div role="status" className="bg-card border border-border rounded-lg px-4 py-3">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
                <span className="sr-only">ARIA is replying…</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Completion banner */}
      {isComplete && (
        <div className="bg-cg-sage-subtle border-t border-cg-sage-subtle px-4 py-3">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
            <p className="text-foreground">
              <CheckCircle className="inline h-4 w-4 mr-1" aria-hidden="true" />
              It looks like we&apos;ve covered everything. Ready to review?
            </p>
            <Button size="sm" onClick={viewSummary}>
              Review summary
            </Button>
          </div>
        </div>
      )}

      {/* Input */}
      <div className="bg-card border-t border-border px-4 py-4">
        {error && (
          <p role="alert" className="max-w-3xl mx-auto mb-3 text-sm text-cg-error">{error}</p>
        )}
        {messages.filter(m => m.role === "user").length >= 3 && !isComplete && (
          <div className="max-w-3xl mx-auto mb-3 flex justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsComplete(true)}
              className="text-cg-sage-dark border-cg-sage-subtle hover:bg-cg-sage-subtle hover:text-cg-sage-dark"
            >
              <CheckCircle className="h-4 w-4 mr-1" aria-hidden="true" />
              I&apos;m done, review now
            </Button>
          </div>
        )}
        <label htmlFor="intake-reply" className="max-w-3xl mx-auto block mb-1 text-sm font-medium text-foreground">
          Your answer
        </label>
        <div className="max-w-3xl mx-auto flex gap-2">
          <Input
            id="intake-reply"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type your answer…"
            disabled={sending}
            className="flex-1"
          />
          <Button aria-label="Send message" onClick={sendMessage} disabled={sending || !inputValue.trim()}>
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </div>
        <p className="max-w-3xl mx-auto text-sm text-muted-foreground mt-2 text-center">
          ARIA is an AI assistant. It does not provide legal advice.
        </p>
      </div>
    </div>
  );
}
