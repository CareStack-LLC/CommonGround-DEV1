"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Bot,
  User,
  Download,
  Search,
  RefreshCw,
  Clock,
  MessageSquare,
  Copy,
  ChevronDown,
  ChevronUp,
  Printer,
  Loader2,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProfessionalAuth } from "../../../layout";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface IntakeSession {
  id: string;
  client_name: string;
  client_email: string;
  status: string;
  intake_type: string;
  created_at: string;
  completed_at?: string;
  message_count: number;
}

interface IntakeMessage {
  id: string;
  role: "assistant" | "user";
  content: string;
  created_at: string;
  metadata?: {
    intent?: string;
    entities?: string[];
    confidence?: number;
  };
}

/** Fetches the session and its transcript. Never sets state. */
async function requestTranscript(
  token: string,
  sessionId: string
): Promise<{ session: IntakeSession | null; messages: IntakeMessage[] | null }> {
  const result: { session: IntakeSession | null; messages: IntakeMessage[] | null } = {
    session: null,
    messages: null,
  };
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const sessionResponse = await fetch(
      `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}`,
      { headers }
    );
    if (sessionResponse.ok) {
      result.session = await sessionResponse.json();
    }

    const transcriptResponse = await fetch(
      `${API_BASE}/api/v1/professional/intake/sessions/${sessionId}/transcript`,
      { headers }
    );
    if (transcriptResponse.ok) {
      const transcriptData = await transcriptResponse.json();
      result.messages = transcriptData.messages || [];
    }
  } catch (error) {
    console.error("Error fetching transcript:", error);
  }
  return result;
}

function isValidDate(dateStr: string) {
  return !Number.isNaN(new Date(dateStr).getTime());
}

export default function IntakeTranscriptPage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const { toast } = useToast();
  const sessionId = params.sessionId as string;
  const transcriptRef = useRef<HTMLDivElement>(null);

  const [session, setSession] = useState<IntakeSession | null>(null);
  const [messages, setMessages] = useState<IntakeMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterRole, setFilterRole] = useState<"all" | "assistant" | "user">("all");
  const [expandedMessages, setExpandedMessages] = useState<Set<string>>(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);

  // State is only set in the promise callback, so this can run from an effect.
  const fetchData = useCallback(() => {
    if (!token || !sessionId) return Promise.resolve();
    return requestTranscript(token, sessionId).then((result) => {
      if (result.session) setSession(result.session);
      if (result.messages) setMessages(result.messages);
      setIsLoading(false);
    });
  }, [token, sessionId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const refreshTranscript = () => {
    setIsRefreshing(true);
    fetchData().then(() => setIsRefreshing(false));
  };

  const copyTranscript = () => {
    const text = messages
      .map((m) => `[${m.role === "assistant" ? "ARIA" : "Client"}] ${m.content}`)
      .join("\n\n");
    navigator.clipboard.writeText(text);
    toast({
      title: "Transcript copied",
      description: "The full transcript is on your clipboard.",
    });
  };

  const exportTranscript = () => {
    const text = [
      `ARIA Pro Intake Transcript`,
      `Client: ${session?.client_name}`,
      `Date: ${session?.created_at && isValidDate(session.created_at) ? formatDate(session.created_at) : "Unknown"}`,
      `Status: ${session?.status}`,
      `---`,
      "",
      ...messages.map(
        (m) =>
          `[${formatDateTime(m.created_at)}] ${
            m.role === "assistant" ? "ARIA" : "Client"
          }:\n${m.content}`
      ),
    ].join("\n\n");

    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `intake-transcript-${sessionId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printTranscript = () => {
    window.print();
  };

  const filteredMessages = messages.filter((msg) => {
    if (filterRole !== "all" && msg.role !== filterRole) return false;
    if (searchQuery && !msg.content.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });

  function formatTime(dateStr: string) {
    if (!isValidDate(dateStr)) return "";
    return new Date(dateStr).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function formatDate(dateStr: string) {
    if (!isValidDate(dateStr)) return "";
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }

  function formatDateTime(dateStr: string) {
    if (!isValidDate(dateStr)) return "";
    return `${formatDate(dateStr)}, ${formatTime(dateStr)}`;
  }

  const assistantCount = messages.filter((m) => m.role === "assistant").length;
  const clientCount = messages.filter((m) => m.role === "user").length;

  const toggleMessageExpand = (id: string) => {
    setExpandedMessages((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 min-h-[50vh]" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-cg-sage-dark" />
        <p className="text-sm text-muted-foreground">Loading the transcript…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 print:space-y-4">
      {/* Back Link - hidden on print */}
      <Link
        href={`/professional/intake/${sessionId}`}
        className="inline-flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground print:hidden"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to session
      </Link>

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:block">
        <div className="flex items-center gap-4">
          <MessageSquare className="h-8 w-8 text-cg-slate shrink-0 print:hidden" />
          <div>
            <h1 className="font-serif text-2xl font-bold text-foreground">Conversation transcript</h1>
            <div className="flex flex-wrap items-center gap-2 mt-1 text-muted-foreground">
              <span>{session?.client_name}</span>
              <span aria-hidden="true">|</span>
              <span>{formatDate(session?.created_at || "")}</span>
              <span aria-hidden="true">|</span>
              <span>{messages.length} message{messages.length === 1 ? "" : "s"}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={refreshTranscript} disabled={isRefreshing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
            {isRefreshing ? "Refreshing transcript…" : "Refresh transcript"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Download className="h-4 w-4 mr-2" />
                Export transcript
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={copyTranscript}>
                <Copy className="h-4 w-4 mr-2" />
                Copy to clipboard
              </DropdownMenuItem>
              <DropdownMenuItem onClick={exportTranscript}>
                <Download className="h-4 w-4 mr-2" />
                Download as text
              </DropdownMenuItem>
              <DropdownMenuItem onClick={printTranscript}>
                <Printer className="h-4 w-4 mr-2" />
                Print transcript
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Search and Filters - hidden on print */}
      <Card className="print:hidden">
        <CardContent className="py-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <Label htmlFor="transcript-search" className="sr-only">Search the transcript</Label>
              <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="transcript-search"
                type="search"
                placeholder="Search the transcript"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
              </div>
            </div>
            <div className="flex items-center gap-2" role="group" aria-label="Show messages from">
              <Button
                variant={filterRole === "all" ? "default" : "outline"}
                size="sm"
                aria-pressed={filterRole === "all"}
                onClick={() => setFilterRole("all")}
              >
                All
              </Button>
              <Button
                variant={filterRole === "assistant" ? "default" : "outline"}
                size="sm"
                aria-pressed={filterRole === "assistant"}
                onClick={() => setFilterRole("assistant")}
              >
                <Bot className="h-4 w-4 mr-1" />
                ARIA
              </Button>
              <Button
                variant={filterRole === "user" ? "default" : "outline"}
                size="sm"
                aria-pressed={filterRole === "user"}
                onClick={() => setFilterRole("user")}
              >
                <User className="h-4 w-4 mr-1" />
                Client
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4 print:hidden">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Total messages</p>
            <p className="text-2xl font-bold">{messages.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">ARIA messages</p>
            <p className="text-2xl font-bold text-cg-slate">
              {assistantCount}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Client responses</p>
            <p className="text-2xl font-bold text-cg-sage-dark">
              {clientCount}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Transcript */}
      <Card ref={transcriptRef}>
        <CardHeader className="print:pb-2">
          <CardTitle className="text-base">Full transcript</CardTitle>
          <CardDescription className="print:hidden">
            Complete conversation between ARIA and the client.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {filteredMessages.length > 0 ? (
            <ol className="space-y-4 print:space-y-2">
              {filteredMessages.map((message) => {
                const isLongMessage = message.content.length > 500;
                const isExpanded = expandedMessages.has(message.id);
                const displayContent =
                  isLongMessage && !isExpanded
                    ? message.content.slice(0, 500) + "..."
                    : message.content;

                return (
                  <li
                    key={message.id}
                    className={`flex gap-3 print:block ${
                      message.role === "assistant" ? "" : "flex-row-reverse print:flex-row"
                    }`}
                  >
                    <Avatar className="h-8 w-8 shrink-0 print:hidden">
                      <AvatarFallback
                        className={
                          message.role === "assistant"
                            ? "bg-cg-slate-subtle text-cg-slate"
                            : "bg-cg-sage-subtle text-cg-sage-dark"
                        }
                      >
                        {message.role === "assistant" ? (
                          <Bot className="h-4 w-4" />
                        ) : (
                          <User className="h-4 w-4" />
                        )}
                      </AvatarFallback>
                    </Avatar>
                    <div
                      className={`flex-1 ${
                        message.role === "assistant" ? "pr-12 print:pr-0" : "pl-12 print:pl-0"
                      }`}
                    >
                      <p className="sr-only print:hidden">{message.role === "assistant" ? "ARIA" : "Client"}:</p>
                      {/* Print-only header */}
                      <div className="hidden print:block font-medium mb-1">
                        [{formatTime(message.created_at)}]{" "}
                        {message.role === "assistant" ? "ARIA" : "Client"}:
                      </div>
                      <div
                        className={`p-3 rounded-lg print:p-0 print:bg-transparent ${
                          message.role === "assistant" ? "bg-muted" : "bg-cg-sage-subtle"
                        }`}
                      >
                        <p className="text-sm whitespace-pre-wrap">{displayContent}</p>
                        {isLongMessage && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="mt-2 text-sm print:hidden"
                            aria-expanded={isExpanded}
                            onClick={() => toggleMessageExpand(message.id)}
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="h-4 w-4 mr-1" />
                                Show less
                              </>
                            ) : (
                              <>
                                <ChevronDown className="h-4 w-4 mr-1" />
                                Show full message
                              </>
                            )}
                          </Button>
                        )}
                      </div>
                      <div className="flex items-center justify-between mt-1 print:hidden">
                        <p className="text-xs text-muted-foreground">
                          {formatDateTime(message.created_at)}
                        </p>
                        {message.metadata?.intent && (
                          <Badge variant="outline" className="text-xs">
                            {message.metadata.intent}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="text-center py-8 text-muted-foreground print:hidden">
              <MessageSquare className="h-12 w-12 mx-auto mb-3" />
              <p>
                {searchQuery || filterRole !== "all"
                  ? "No messages match this search. Try another word or show all messages."
                  : "No messages yet. The conversation appears here once the client starts the intake."}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Timeline View - hidden on print */}
      {messages.length > 0 && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Clock className="h-4 w-4" />
              Conversation timeline
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div aria-hidden="true" className="flex items-center gap-2 overflow-x-auto pb-2">
              {messages.map((message, index) => (
                <div
                  key={message.id}
                  className={`flex flex-col items-center ${
                    index < messages.length - 1 ? "flex-1" : ""
                  }`}
                >
                  <div
                    className={`w-3 h-3 rounded-full ${
                      message.role === "assistant" ? "bg-cg-slate" : "bg-cg-sage"
                    }`}
                  />
                  {index < messages.length - 1 && (
                    <div className="w-full h-0.5 bg-muted mt-1.5" />
                  )}
                  {index % 5 === 0 && (
                    <span className="text-xs text-muted-foreground mt-1">
                      {formatTime(message.created_at)}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs text-muted-foreground mt-2">
              <span>Started {formatDateTime(messages[0]?.created_at || "")}</span>
              <span>Ended {formatDateTime(messages[messages.length - 1]?.created_at || "")}</span>

            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
