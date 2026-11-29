"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  MessageSquare,
  Send,
  RefreshCw,
  User,
  CheckCheck,
  Check,
  Search,
  AlertCircle,
} from "lucide-react";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useProfessionalAuth } from "../../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface MessageThread {
  id: string;
  participant_name: string;
  participant_role: string;
  last_message: string;
  last_message_at: string;
  unread_count: number;
}

interface Message {
  id: string;
  content: string;
  sender_id: string;
  sender_type: "professional" | "parent";
  sender_name?: string;
  is_read: boolean;
  read_at?: string;
  sent_at: string;
  thread_id?: string;
}

const initials = (name: string) =>
  name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);

export default function ClientMessagingPage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const familyFileId = params.familyFileId as string;

  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [selectedThread, setSelectedThread] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Loading is derived from which request last finished, so the effect never
  // sets state synchronously.
  const requestKey = `${familyFileId}|${token ?? ""}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = loadedKey !== requestKey;

  const fetchThreads = useCallback(() => {
    if (!token || !familyFileId) return Promise.resolve();
    const key = `${familyFileId}|${token}`;

    return fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/messages/threads`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        if (response.ok) {
          const data = await response.json();
          const items: MessageThread[] = data.items || [];
          setThreads(items);
          // Auto-select first thread if none selected
          if (items.length > 0) {
            setSelectedThread((prev) => prev ?? items[0].id);
          }
        }
      })
      .catch((error) => {
        console.error("Error fetching threads:", error);
      })
      .then(() => setLoadedKey(key));
  }, [familyFileId, token]);

  const markThreadAsRead = useCallback(
    async (threadId: string) => {
      if (!token || !familyFileId) return;

      try {
        await fetch(
          `${API_BASE}/api/v1/professional/cases/${familyFileId}/messages/threads/${threadId}/read`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        // Update local state
        setThreads((prev) =>
          prev.map((t) => (t.id === threadId ? { ...t, unread_count: 0 } : t))
        );
      } catch (error) {
        console.error("Error marking thread as read:", error);
      }
    },
    [familyFileId, token]
  );

  const fetchMessages = useCallback(
    (threadId: string) => {
      if (!token || !familyFileId) return Promise.resolve();

      return fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/messages?thread_id=${threadId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      )
        .then(async (response) => {
          if (response.ok) {
            const data = await response.json();
            setMessages(data.items || []);
            // Mark messages as read
            markThreadAsRead(threadId);
          }
        })
        .catch((error) => {
          console.error("Error fetching messages:", error);
        });
    },
    [familyFileId, token, markThreadAsRead]
  );

  useEffect(() => {
    fetchThreads();
  }, [fetchThreads]);

  useEffect(() => {
    if (selectedThread) {
      fetchMessages(selectedThread);
    }
  }, [selectedThread, fetchMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = async () => {
    if (!token || !familyFileId || !newMessage.trim() || !selectedThread) return;

    setIsSending(true);
    setSendError(null);
    try {
      const response = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            content: newMessage.trim(),
            thread_id: selectedThread,
          }),
        }
      );

      if (response.ok) {
        const sentMessage = await response.json();
        setMessages((prev) => [...prev, sentMessage]);
        setNewMessage("");
        // Update thread preview
        setThreads((prev) =>
          prev.map((t) =>
            t.id === selectedThread
              ? { ...t, last_message: newMessage.trim(), last_message_at: new Date().toISOString() }
              : t
          )
        );
      } else {
        setSendError("We couldn't send your message. Try again in a moment.");
      }
    } catch (error) {
      console.error("Error sending message:", error);
      setSendError("We couldn't send your message. Check your connection and try again.");
    } finally {
      setIsSending(false);
    }
  };

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    } else if (diffDays === 1) {
      return "Yesterday";
    } else if (diffDays < 7) {
      return date.toLocaleDateString("en-US", { weekday: "long" });
    } else {
      return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    }
  };

  const filteredThreads = threads.filter(
    (t) =>
      !searchQuery ||
      t.participant_name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const selectedThreadData = threads.find((t) => t.id === selectedThread);

  return (
    <div className="space-y-6">
      {/* Back link */}
      <Link
        href={`/professional/cases/${familyFileId}`}
        className="inline-flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to case file
      </Link>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-3">
            <MessageSquare className="h-6 w-6 text-cg-slate" aria-hidden="true" />
            Client messages
          </h1>
          <p className="text-muted-foreground mt-1">
            Secure messages with the case participants you represent.
          </p>
        </div>
        <Button variant="outline" onClick={fetchThreads}>
          <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
          Refresh conversations
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-3 py-12" role="status">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" />
          <span className="text-sm text-muted-foreground">Loading client conversations…</span>
        </div>
      ) : threads.length > 0 ? (
        <div className="grid lg:grid-cols-3 gap-4 h-[calc(100vh-280px)] min-h-[500px]">
          {/* Thread list */}
          <Card className="lg:col-span-1 flex flex-col">
            <CardHeader className="pb-2 space-y-1.5">
              <Label htmlFor="client-thread-search" className="text-sm">Search conversations</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <Input
                  id="client-thread-search"
                  type="search"
                  placeholder="Participant name"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
            </CardHeader>
            <CardContent className="flex-1 overflow-hidden p-0">
              <ScrollArea className="h-full">
                <div className="p-2 space-y-1">
                  {filteredThreads.length === 0 && (
                    <p className="p-3 text-sm text-muted-foreground">
                      No conversations match “{searchQuery}”. Clear the search to see all {threads.length} conversation{threads.length === 1 ? "" : "s"}.
                    </p>
                  )}
                  {filteredThreads.map((thread) => (
                    <button
                      type="button"
                      key={thread.id}
                      onClick={() => setSelectedThread(thread.id)}
                      aria-current={selectedThread === thread.id ? "true" : undefined}
                      className={`w-full p-3 rounded-lg text-left transition-colors ${
                        selectedThread === thread.id
                          ? "bg-cg-sage-subtle border border-cg-sage-tint"
                          : "hover:bg-muted/50"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <Avatar className="h-10 w-10" aria-hidden="true">
                          <AvatarFallback className="bg-cg-slate-subtle text-cg-slate">
                            {initials(thread.participant_name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-sm truncate">
                              {thread.participant_name}
                            </span>
                            <span className="text-xs text-muted-foreground shrink-0">
                              {formatTime(thread.last_message_at)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between mt-0.5">
                            <p className="text-xs text-muted-foreground truncate pr-2">
                              {thread.last_message}
                            </p>
                            {thread.unread_count > 0 && (
                              <Badge className="h-5 min-w-[20px] shrink-0 bg-cg-sage">
                                {thread.unread_count}
                                <span className="sr-only"> unread</span>
                              </Badge>
                            )}
                          </div>
                          <Badge variant="outline" className="text-xs mt-1 capitalize">
                            {thread.participant_role.replace("_", " ")}
                          </Badge>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </ScrollArea>
            </CardContent>
          </Card>

          {/* Messages */}
          <Card className="lg:col-span-2 flex flex-col">
            {selectedThreadData ? (
              <>
                {/* Chat header */}
                <CardHeader className="pb-3 border-b">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10" aria-hidden="true">
                      <AvatarFallback className="bg-cg-slate-subtle text-cg-slate">
                        {initials(selectedThreadData.participant_name)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <h2 className="font-semibold">{selectedThreadData.participant_name}</h2>
                      <p className="text-xs text-muted-foreground capitalize">
                        {selectedThreadData.participant_role.replace("_", " ")}
                      </p>
                    </div>
                  </div>
                </CardHeader>

                {/* Messages area */}
                <CardContent className="flex-1 overflow-hidden p-0">
                  <ScrollArea className="h-full p-4">
                    <div className="space-y-4" role="log" aria-label={`Messages with ${selectedThreadData.participant_name}`}>
                      {messages.length === 0 && (
                        <p className="text-sm text-muted-foreground text-center py-8">
                          No messages in this conversation yet. Messages you and {selectedThreadData.participant_name} send appear here.
                        </p>
                      )}
                      {messages.map((message) => (
                        <MessageBubble
                          key={message.id}
                          message={message}
                          isOwn={message.sender_type === "professional"}
                        />
                      ))}
                      <div ref={messagesEndRef} />
                    </div>
                  </ScrollArea>
                </CardContent>

                {/* Message input */}
                <div className="p-4 border-t space-y-1.5">
                  <Label htmlFor="client-message-input" className="text-sm">
                    Message to {selectedThreadData.participant_name}
                  </Label>
                  <div className="flex gap-2">
                    <Textarea
                      id="client-message-input"
                      placeholder="Write your message"
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          sendMessage();
                        }
                      }}
                      aria-describedby="client-message-hint"
                      className="min-h-[44px] max-h-32 resize-none"
                      rows={1}
                    />
                    <Button
                      aria-label="Send message"
                      onClick={sendMessage}
                      disabled={!newMessage.trim() || isSending}
                      size="icon"
                      className="shrink-0"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  {sendError && (
                    <p role="alert" className="flex items-center gap-1.5 text-sm text-cg-error">
                      <AlertCircle className="h-4 w-4" aria-hidden="true" />
                      {sendError}
                    </p>
                  )}
                  <p id="client-message-hint" className="text-xs text-muted-foreground">
                    Press Enter to send. Press Shift+Enter for a new line.
                  </p>
                </div>
              </>
            ) : (
              <CardContent className="flex-1 flex items-center justify-center">
                <div className="text-center text-muted-foreground">
                  <MessageSquare className="h-12 w-12 mx-auto mb-3" aria-hidden="true" />
                  <p>Select a conversation to read and reply to messages.</p>
                </div>
              </CardContent>
            )}
          </Card>
        </div>
      ) : (
        <Card>
          <CardContent className="py-12 text-center">
            <MessageSquare className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
            <h2 className="text-lg font-medium text-foreground mb-2">No conversations yet</h2>
            <p className="text-muted-foreground">
              When you or a case participant starts a conversation, it appears here.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// Message bubble
function MessageBubble({
  message,
  isOwn,
}: {
  message: Message;
  isOwn: boolean;
}) {
  const formatMessageTime = (timestamp: string) => {
    return new Date(timestamp).toLocaleString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  return (
    <div className={`flex ${isOwn ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[75%] ${
          isOwn
            ? "bg-cg-sage-dark text-white rounded-2xl rounded-br-sm"
            : "bg-muted rounded-2xl rounded-bl-sm"
        } px-4 py-2.5`}
      >
        {!isOwn && (
          <div className="flex items-center gap-2 mb-1">
            <User className="h-3 w-3" aria-hidden="true" />
            <span className="text-xs font-medium">
              {message.sender_name || "Client"}
            </span>
          </div>
        )}
        <p className="text-sm whitespace-pre-wrap">{message.content}</p>
        <div
          className={`flex items-center justify-end gap-1 mt-1 ${
            isOwn ? "text-cg-sage-subtle" : "text-muted-foreground"
          }`}
        >
          <time dateTime={message.sent_at} className="text-xs">{formatMessageTime(message.sent_at)}</time>
          {isOwn && (
            <span className="text-xs">
              {message.is_read ? (
                <CheckCheck className="h-3 w-3" aria-label="Read" />
              ) : (
                <Check className="h-3 w-3" aria-label="Sent" />
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
