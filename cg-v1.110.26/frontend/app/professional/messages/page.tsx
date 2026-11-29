"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MessageSquare,
  Search,
  Filter,
  CheckCircle2,
  ChevronRight,
  RefreshCw,
  MoreVertical,
  Eye,
  Archive,
  Mail,
  MailOpen,
  Inbox,
  Send,
  Plus,
  Loader2,
  Briefcase,
  AlertCircle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useProfessionalAuth } from "../layout";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface Message {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_type: "professional" | "parent";
  sender_email?: string;
  recipient_id: string;
  recipient_name: string;
  case_id?: string;
  case_name?: string;
  family_file_id?: string;
  case_assignment_id?: string;
  subject?: string;
  content: string;
  is_read: boolean;
  is_archived?: boolean;
  sent_at?: string;
  created_at: string;
  updated_at?: string;
  thread_id?: string;
  message_count?: number;
}

type CaseOption = { id: string; title: string; family_file_id: string };

async function requestMessages(token: string, readFilter: string, firmId?: string): Promise<Message[] | null> {
  const params = new URLSearchParams();
  if (readFilter === "unread") params.append("is_read", "false");
  if (readFilter === "read") params.append("is_read", "true");
  if (firmId) params.append("firm_id", firmId);
  const response = await fetch(`${API_BASE}/api/v1/professional/messages?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const data = await response.json();
  return data.items || data || [];
}

async function requestCases(token: string): Promise<CaseOption[] | null> {
  const response = await fetch(`${API_BASE}/api/v1/professional/cases?status=active&limit=50`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const data = await response.json();
  return data.items || data || [];
}

export default function MessagesPage() {
  const { token, activeFirm } = useProfessionalAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [reloadTick, setReloadTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [readFilter, setReadFilter] = useState("all");
  const [showCompose, setShowCompose] = useState(false);
  const [cases, setCases] = useState<CaseOption[]>([]);

  const firmId = activeFirm?.id;
  // Loading is derived: true until the current filter / firm (and reload) has been fetched.
  const loadKey = `${readFilter}-${firmId ?? ""}-${reloadTick}`;
  const isLoading = loadedKey !== loadKey;
  const fetchMessages = () => setReloadTick((t) => t + 1);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    requestMessages(token, readFilter, firmId)
      .then((items) => {
        if (alive && items) setMessages(items);
      })
      .catch((error) => console.error("[Messages] Error fetching messages:", error))
      .finally(() => {
        if (alive) setLoadedKey(loadKey);
      });
    requestCases(token)
      .then((items) => {
        if (alive && items) setCases(items);
      })
      .catch((err) => console.error("[Messages] Error fetching cases:", err));
    return () => {
      alive = false;
    };
  }, [token, readFilter, firmId, loadKey]);

  const markAsRead = async (messageId: string) => {
    if (!token) return;
    try {
      await fetch(`${API_BASE}/api/v1/professional/messages/${messageId}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      setMessages(prev => prev.map(m => m.id === messageId ? { ...m, is_read: true } : m));
    } catch (err) {
      console.error("[Messages] Mark as read failed:", err);
    }
  };

  const archiveMessage = async (messageId: string) => {
    if (!token) return;
    try {
      await fetch(`${API_BASE}/api/v1/professional/messages/${messageId}/archive`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      setMessages(prev => prev.map(m => m.id === messageId ? { ...m, is_archived: true } : m));
    } catch (err) {
      console.error("[Messages] Archive failed:", err);
    }
  };

  const unarchiveMessage = async (messageId: string) => {
    if (!token) return;
    try {
      await fetch(`${API_BASE}/api/v1/professional/messages/${messageId}/unarchive`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      setMessages(prev => prev.map(m => m.id === messageId ? { ...m, is_archived: false } : m));
    } catch (err) {
      console.error("[Messages] Unarchive failed:", err);
    }
  };

  const filteredMessages = messages.filter(
    (message) =>
      !searchQuery ||
      message.sender_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      message.subject?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      message.content?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      message.case_name?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const formatRelativeTime = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / (1000 * 60));
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);
    if (days > 7) return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    if (days > 0) return `${days} day${days !== 1 ? "s" : ""} ago`;
    if (hours > 0) return `${hours} hr ago`;
    if (minutes > 0) return `${minutes} min ago`;
    return "Just now";
  };

  const stats = {
    total: messages.length,
    unread: messages.filter((m) => !m.is_read).length,
    read: messages.filter((m) => m.is_read).length,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-serif text-foreground tracking-tight">Messages</h1>
          <p className="text-sm text-muted-foreground mt-1">Messages between you and the parents on your cases.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={fetchMessages} className="border-border text-foreground hover:bg-background rounded-xl">
            <RefreshCw className="h-3.5 w-3.5 mr-2" aria-hidden="true" />
            Refresh messages
          </Button>
          <Button onClick={() => setShowCompose(true)} className="rounded-xl font-semibold">
            <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
            New message
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3" role="group" aria-label="Filter messages">
        {[
          { key: "all", label: "All messages", value: stats.total, icon: Inbox },
          { key: "unread", label: "Unread", value: stats.unread, icon: Mail },
          { key: "read", label: "Read", value: stats.read, icon: MailOpen },
        ].map((stat) => (
          <button
            type="button"
            key={stat.key}
            onClick={() => setReadFilter(stat.key)}
            aria-pressed={readFilter === stat.key}
            className={`p-4 rounded-2xl text-left transition-colors ${
              readFilter === stat.key
                ? "bg-card border-2 border-cg-sage"
                : "bg-card border border-border hover:border-cg-sage/40"
            }`}
          >
            <span className="flex items-center justify-between">
              <span>
                <span className="block text-2xl font-bold text-foreground">{stat.value}</span>
                <span className="block text-sm text-muted-foreground font-semibold mt-1">{stat.label}</span>
              </span>
              <stat.icon className={`h-5 w-5 ${readFilter === stat.key ? "text-cg-sage" : "text-muted-foreground"}`} aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>

      {/* Search */}
      <Card className="border border-border bg-card rounded-2xl">
        <CardContent className="py-3 flex items-center">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 w-full">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="messages-search">Search messages</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <Input
                  id="messages-search"
                  type="search"
                  placeholder="Name, subject, message or case"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 border-border focus:border-cg-sage focus:ring-cg-sage"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="messages-read-filter">Show</Label>
            <Select value={readFilter} onValueChange={setReadFilter}>
              <SelectTrigger id="messages-read-filter" className="w-full sm:w-44 border-border">
                <Filter className="h-4 w-4 mr-2 text-muted-foreground" aria-hidden="true" />
                <SelectValue placeholder="All messages" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All messages</SelectItem>
                <SelectItem value="unread">Unread</SelectItem>
                <SelectItem value="read">Read</SelectItem>
              </SelectContent>
            </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Message List */}
      {isLoading ? (
        <div className="space-y-3" role="status" aria-busy="true">
          <span className="sr-only">Loading your messages…</span>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-muted rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : filteredMessages.length > 0 ? (
        <ul className="space-y-2">
          {filteredMessages.map((message) => {
            const isSentByMe = message.sender_type === "professional";
            const contactName = isSentByMe ? message.recipient_name : message.sender_name;
            const contactInitials = contactName ? contactName.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase() : "?";

            const threadHref = message.family_file_id
              ? `/professional/cases/${message.family_file_id}/messages`
              : null;
            const isUnread = !message.is_read && !isSentByMe;

            return (
              <li
                key={message.id}
                className={`group relative flex items-start gap-4 p-4 rounded-2xl border transition-colors ${
                  isUnread
                    ? "bg-background border-cg-sage/30 hover:border-cg-sage/50"
                    : "bg-card border-border hover:border-cg-sage/30"
                }`}
              >
                {/* Whole-row link to the thread; the actions menu sits above it */}
                {threadHref && (
                  <Link
                    href={threadHref}
                    className="absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cg-sage"
                    aria-label={`Open thread with ${contactName || "unknown contact"}${message.subject ? `: ${message.subject}` : ""}${isUnread ? ", unread" : ""}`}
                  />
                )}
                <Avatar className={`h-10 w-10 shrink-0 ${isUnread ? "ring-2 ring-cg-sage/20" : ""}`} aria-hidden="true">
                  <AvatarFallback className={`text-xs font-semibold ${isUnread ? "bg-foreground text-white" : "bg-muted text-foreground"}`}>
                    {contactInitials}
                  </AvatarFallback>
                </Avatar>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className={`text-sm truncate ${isUnread ? "font-bold text-foreground" : "font-medium text-foreground"}`}>
                        {contactName || "Unknown contact"}
                      </h3>
                      {isSentByMe && (
                        <Badge className="bg-background text-cg-sage-dark border border-cg-sage/20 shrink-0 text-xs font-semibold">
                          <Send className="h-2.5 w-2.5 mr-1" aria-hidden="true" />
                          Sent
                        </Badge>
                      )}
                      {isUnread && (
                        <>
                          <span className="w-2 h-2 rounded-full bg-cg-sage shrink-0" aria-hidden="true" />
                          <span className="sr-only">Unread</span>
                        </>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {formatRelativeTime(message.sent_at || message.created_at)}
                    </span>
                  </div>

                  {message.subject && (
                    <p className={`text-sm mt-0.5 truncate ${isUnread ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                      {message.subject}
                    </p>
                  )}

                  <p className="text-sm text-muted-foreground mt-1 line-clamp-1">
                    {isSentByMe && <span>You: </span>}
                    {message.content}
                  </p>

                  {message.case_name && (
                    <div className="flex items-center gap-1.5 mt-2">
                      <Briefcase className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                      <span className="text-xs text-muted-foreground font-medium">{message.case_name}</span>
                    </div>
                  )}
                </div>

                <div className="relative flex items-center gap-1 shrink-0">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        aria-label={`Actions for message from ${contactName || "unknown contact"}`}
                        variant="ghost"
                        size="icon"
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 transition-opacity rounded-lg"
                      >
                        <MoreVertical className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => { if (threadHref) router.push(threadHref); }}>
                        <Eye className="h-4 w-4 mr-2" aria-hidden="true" /> View thread
                      </DropdownMenuItem>
                      {isUnread && (
                        <DropdownMenuItem onClick={() => markAsRead(message.id)}>
                          <CheckCircle2 className="h-4 w-4 mr-2" aria-hidden="true" /> Mark as read
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => {
                          if (message.is_archived) {
                            unarchiveMessage(message.id);
                          } else {
                            archiveMessage(message.id);
                          }
                        }}
                      >
                        <Archive className="h-4 w-4 mr-2" aria-hidden="true" /> {message.is_archived ? "Unarchive message" : "Archive message"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <ChevronRight className="h-4 w-4 text-muted-foreground transition-colors" aria-hidden="true" />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Card className="border border-dashed border-border bg-card rounded-2xl">
          <CardContent className="py-20 flex flex-col items-center justify-center text-center">
            <MessageSquare className="h-10 w-10 text-cg-sage mb-5" aria-hidden="true" />
            <p className="text-lg font-semibold text-foreground mb-1.5">
              {searchQuery || readFilter !== "all" ? "No messages match" : "No messages yet"}
            </p>
            <p className="text-sm text-muted-foreground max-w-sm">
              {searchQuery || readFilter !== "all"
                ? "Try a different search, or show all messages."
                : "Messages with the parents on your cases will appear here."}
            </p>
            {!searchQuery && readFilter === "all" && (
              <Button onClick={() => setShowCompose(true)} className="mt-5 rounded-xl font-semibold">
                <Plus className="h-4 w-4 mr-2" aria-hidden="true" /> New message
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Compose Dialog */}
      <ComposeDialog
        open={showCompose}
        onClose={() => setShowCompose(false)}
        cases={cases}
        token={token || ""}
        onSent={() => { setShowCompose(false); fetchMessages(); toast({ title: "Message sent" }); }}
      />
    </div>
  );
}

// ─── Compose Dialog ──────────────────────────────────────────────────────────

function ComposeDialog({
  open,
  onClose,
  cases,
  token,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  cases: CaseOption[];
  token: string;
  onSent: () => void;
}) {
  const [selectedCaseId, setSelectedCaseId] = useState("");
  const [subject, setSubject] = useState("");
  const [content, setContent] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const handleSend = async () => {
    if (!token || !content.trim()) return;
    setIsSending(true);
    setSendError(null);
    try {
      const caseItem = cases.find((c) => c.id === selectedCaseId || c.family_file_id === selectedCaseId);
      const response = await fetch(`${API_BASE}/api/v1/professional/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          family_file_id: caseItem?.family_file_id || selectedCaseId,
          subject: subject.trim() || undefined,
          content: content.trim(),
        }),
      });
      if (response.ok) {
        setSubject("");
        setContent("");
        setSelectedCaseId("");
        onSent();
      } else {
        setSendError("We couldn't send this message. Try again.");
      }
    } catch (error) {
      console.error("Error sending message:", error);
      setSendError("We couldn't send this message. Check your connection and try again.");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg border border-border rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Send className="h-4 w-4 text-cg-sage" aria-hidden="true" />
            New message
          </DialogTitle>
          <DialogDescription>
            Send a message to a client on one of your active cases.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="compose-case" className="text-sm font-medium text-foreground">Case</Label>
            <Select value={selectedCaseId} onValueChange={setSelectedCaseId}>
              <SelectTrigger id="compose-case" className="border-border focus:border-cg-sage">
                <SelectValue placeholder="Choose a case" />
              </SelectTrigger>
              <SelectContent>
                {cases.length === 0 ? (
                  <SelectItem value="_none" disabled>No active cases yet</SelectItem>
                ) : (
                  cases.map((c) => (
                    <SelectItem key={c.id} value={c.family_file_id || c.id}>
                      {c.title || `Case ${c.id.slice(0, 8)}`}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="compose-subject" className="text-sm font-medium text-foreground">Subject <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Input
              id="compose-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="border-border focus:border-cg-sage focus:ring-cg-sage"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="compose-message" className="text-sm font-medium text-foreground">Message</Label>
            <Textarea
              id="compose-message"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="min-h-[140px] border-border focus:border-cg-sage focus:ring-cg-sage text-sm leading-relaxed resize-y"
            />
          </div>
          {sendError && (
            <p role="alert" className="flex items-center gap-2 text-sm text-cg-error">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {sendError}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="rounded-xl border-border">
            Cancel
          </Button>
          <Button
            onClick={handleSend}
            disabled={!content.trim() || !selectedCaseId || isSending}
            className="rounded-xl font-semibold"
          >
            {isSending ? (
              <><Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> Sending…</>
            ) : (
              <><Send className="h-4 w-4 mr-2" aria-hidden="true" /> Send message</>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
