"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  MessageSquare,
  RefreshCw,
  Users,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Filter,
  Search,
  ChevronDown,
  ChevronUp,
  Bot,
  Calendar,
  BarChart3,
  ImageIcon,
  FileIcon,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useProfessionalAuth } from "../../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface MessageThread {
  id: string;
  subject?: string;
  participant_ids?: string[];
  message_count: number;
  last_message_at: string;
  has_interventions?: boolean;
}

interface ParentMessage {
  id: string;
  content: string;
  sender_name: string;
  sender_role: "parent_a" | "parent_b";
  sent_at: string;
  was_flagged: boolean;
  flag_category?: string;
  was_rewritten: boolean;
  original_content?: string;
  has_attachments: boolean;
  attachments?: {
    id: string;
    filename: string;
    file_type: string;
    url: string;
  }[];
}

interface CommunicationStats {
  // Backend fields
  period_days?: number;
  total_messages: number;
  flagged_messages?: number;
  flag_rate?: number;
  messages_by_sender?: Record<string, number>;
  recent_trend?: "increasing" | "decreasing" | "stable";
  last_7_days?: number;
  previous_7_days?: number;
  // Legacy/optional fields for backwards compatibility
  messages_last_30_days?: number;
  avg_response_time_hours?: number;
  intervention_rate?: number;
  messages_by_parent?: {
    parent_a: number;
    parent_b: number;
  };
  sentiment_trend?: "improving" | "stable" | "declining";
  // Enhanced stats
  good_faith_scores?: {
    parent_a: number;
    parent_b: number;
  };
  flag_categories?: Record<string, number>;
  topic_categories?: Record<string, number>;
  weekly_message_counts?: Array<{
    week: string;
    count: number;
    flagged: number;
  }>;
}

const authHeaders = (token: string) => ({ Authorization: `Bearer ${token}` });

async function requestOverview(
  token: string,
  familyFileId: string
): Promise<{ threads: MessageThread[] | null; stats: CommunicationStats | null }> {
  // Fetch threads and stats in parallel
  const [threadsRes, statsRes] = await Promise.all([
    fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/communications/threads`, {
      headers: authHeaders(token),
    }),
    fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/communications/stats`, {
      headers: authHeaders(token),
    }),
  ]);
  if (!threadsRes.ok && !statsRes.ok) {
    throw new Error(`Communications request failed: ${threadsRes.status}`);
  }
  let threads: MessageThread[] | null = null;
  if (threadsRes.ok) {
    const threadsData = await threadsRes.json();
    threads = threadsData.threads || threadsData.items || [];
  }
  const stats: CommunicationStats | null = statsRes.ok ? await statsRes.json() : null;
  return { threads, stats };
}

async function requestThreadMessages(
  token: string,
  familyFileId: string,
  threadId: string
): Promise<ParentMessage[] | null> {
  const response = await fetch(
    `${API_BASE}/api/v1/professional/cases/${familyFileId}/communications?thread_id=${threadId}&limit=100`, // Increase limit for context
    {
      headers: authHeaders(token),
    }
  );
  if (!response.ok) return null;
  const data = await response.json();
  return data.messages || data.items || []; // Handle both response formats
}

/** Full date and time for professional surfaces, e.g. "March 4, 2026, 3:15 PM". */
function formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "time not recorded";
  return date.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function CommunicationsPage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const familyFileId = params.familyFileId as string;

  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [messages, setMessages] = useState<ParentMessage[]>([]);
  const [stats, setStats] = useState<CommunicationStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedThread, setSelectedThread] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<"all" | "flagged" | "rewritten">("all");
  const [expandedMessages, setExpandedMessages] = useState<Set<string>>(new Set());

  const [loadError, setLoadError] = useState(false);

  const applyOverview = (data: { threads: MessageThread[] | null; stats: CommunicationStats | null }) => {
    if (data.threads) {
      const items = data.threads;
      setThreads(items);
      // Auto-select first thread if available
      setSelectedThread((prev) => prev ?? (items.length > 0 ? items[0].id : null));
    }
    if (data.stats) setStats(data.stats);
    setLoadError(false);
  };

  useEffect(() => {
    if (!token || !familyFileId) return;
    let alive = true;
    requestOverview(token, familyFileId)
      .then((data) => {
        if (alive) applyOverview(data);
      })
      .catch((error) => {
        console.error("Error fetching communications:", error);
        if (alive) setLoadError(true);
      })
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [familyFileId, token]);

  // Load the selected thread, then poll every 10 seconds for new messages.
  useEffect(() => {
    if (!selectedThread || !token || !familyFileId) return;
    let alive = true;
    const load = () =>
      requestThreadMessages(token, familyFileId, selectedThread)
        .then((items) => {
          if (alive && items) setMessages(items);
        })
        .catch((error) => console.error("Error fetching messages:", error));
    load();
    const interval = setInterval(load, 10000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [selectedThread, token, familyFileId]);

  const fetchData = () => {
    if (!token || !familyFileId) return;
    setIsLoading(true);
    requestOverview(token, familyFileId)
      .then(applyOverview)
      .catch((error) => {
        console.error("Error fetching communications:", error);
        setLoadError(true);
      })
      .finally(() => setIsLoading(false));
  };

  const toggleMessageExpand = (messageId: string) => {
    setExpandedMessages((prev) => {
      const next = new Set(prev);
      if (next.has(messageId)) {
        next.delete(messageId);
      } else {
        next.add(messageId);
      }
      return next;
    });
  };

  const filteredMessages = messages.filter((msg) => {
    if (filterType === "flagged" && !msg.was_flagged) return false;
    if (filterType === "rewritten" && !msg.was_rewritten) return false;
    if (searchQuery && !msg.content.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });

  const getSentimentIcon = (trend: string) => {
    switch (trend) {
      case "improving":
      case "increasing":
        return <TrendingUp className="h-4 w-4 text-cg-sage" aria-hidden="true" />;
      case "declining":
      case "decreasing":
        return <TrendingDown className="h-4 w-4 text-cg-slate" aria-hidden="true" />;
      default:
        return <BarChart3 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
    }
  };

  return (
    <div className="space-y-6">
      {/* Back Link */}
      <Link
        href={`/professional/cases/${familyFileId}`}
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to case
      </Link>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-3">
            <MessageSquare className="h-6 w-6 text-cg-slate" aria-hidden="true" />
            Parent communications
          </h1>
          <p className="text-muted-foreground mt-1">
            Message history between the parents
          </p>
        </div>
        <Button variant="outline" onClick={fetchData}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh messages
        </Button>
      </div>

      {loadError && !isLoading && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-cg-error/30 bg-cg-error-subtle p-4 text-sm text-cg-error-dark">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
          We couldn&apos;t load communications for this case. Check your connection and select Refresh messages.
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-3 py-12 text-muted-foreground" role="status">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" />
          Loading communications…
        </div>
      ) : (
        <>
          {/* Stats Cards */}
          {stats && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Card>
                <CardContent className="pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Total messages</p>
                      <p className="text-2xl font-bold">{stats.total_messages}</p>
                    </div>
                    <MessageSquare className="h-8 w-8 text-muted-foreground opacity-50" aria-hidden="true" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">{stats.last_7_days != null ? "Last 7 days" : "Last 30 days"}</p>
                      <p className="text-2xl font-bold">{stats.last_7_days ?? stats.messages_last_30_days ?? 0}</p>
                    </div>
                    <Calendar className="h-8 w-8 text-muted-foreground opacity-50" aria-hidden="true" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">
                        {stats.flag_rate != null || stats.intervention_rate != null ? "ARIA flag rate" : "Flagged messages"}
                      </p>
                      <p className="text-2xl font-bold">
                        {stats.flag_rate != null ? `${stats.flag_rate}%` :
                          stats.intervention_rate != null ? `${(stats.intervention_rate * 100).toFixed(1)}%` :
                            `${stats.flagged_messages ?? 0}`}
                      </p>
                    </div>
                    <Bot className="h-8 w-8 text-muted-foreground opacity-50" aria-hidden="true" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Message volume trend</p>
                      <div className="flex items-center gap-2 mt-1">
                        {getSentimentIcon(stats.recent_trend || stats.sentiment_trend || "stable")}
                        <span className="text-lg font-medium capitalize">
                          {stats.recent_trend || stats.sentiment_trend || "stable"}
                        </span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Enhanced Stats Grid */}
          {stats && (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Message Balance - shows messages_by_parent or messages_by_sender */}
              {(stats.messages_by_parent || stats.messages_by_sender) && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <Users className="h-4 w-4" aria-hidden="true" />
                      Messages by parent
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {stats.messages_by_parent ? (
                        <>
                          <div>
                            <div className="flex justify-between text-sm mb-1">
                              <span>Parent A</span>
                              <span className="font-medium">{stats.messages_by_parent.parent_a ?? 0}</span>
                            </div>
                            <div className="h-2 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-cg-slate rounded-full"
                                style={{
                                  width: `${stats.total_messages > 0 ? ((stats.messages_by_parent.parent_a ?? 0) / stats.total_messages) * 100 : 0}%`,
                                }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="flex justify-between text-sm mb-1">
                              <span>Parent B</span>
                              <span className="font-medium">{stats.messages_by_parent.parent_b ?? 0}</span>
                            </div>
                            <div className="h-2 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-cg-sage rounded-full"
                                style={{
                                  width: `${stats.total_messages > 0 ? ((stats.messages_by_parent.parent_b ?? 0) / stats.total_messages) * 100 : 0}%`,
                                }}
                              />
                            </div>
                          </div>
                        </>
                      ) : stats.messages_by_sender ? (
                        <>
                          {Object.entries(stats.messages_by_sender).slice(0, 2).map(([senderId, count], index) => (
                            <div key={senderId}>
                              <div className="flex justify-between text-sm mb-1">
                                <span>Sender {index + 1}</span>
                                <span className="font-medium">{count}</span>
                              </div>
                              <div className="h-2 bg-muted rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${index === 0 ? 'bg-cg-slate' : 'bg-cg-sage'}`}
                                  style={{
                                    width: `${stats.total_messages > 0 ? (count / stats.total_messages) * 100 : 0}%`,
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                        </>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* ARIA Flag Categories (Moved here) */}
              {stats.flag_categories && Object.keys(stats.flag_categories).length > 0 && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      Flag categories
                    </CardTitle>
                    <CardDescription className="text-sm">
                      Types of ARIA interventions
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {Object.entries(stats.flag_categories)
                        .sort(([, a], [, b]) => b - a)
                        .slice(0, 5)
                        .map(([category, count]) => (
                          <div key={category} className="flex items-center justify-between">
                            <span className="text-sm capitalize">
                              {category.replace(/_/g, " ")}
                            </span>
                            <Badge variant="outline" className="text-xs">
                              {count}
                            </Badge>
                          </div>
                        ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Good Faith Scores */}
              {stats.good_faith_scores && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <TrendingUp className="h-4 w-4" aria-hidden="true" />
                      Good-faith scores
                    </CardTitle>
                    <CardDescription className="text-sm">
                      Communication quality as scored by ARIA
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div>
                        <div className="flex justify-between text-sm mb-1">
                          <span>Parent A</span>
                          <span className={`font-medium ${stats.good_faith_scores.parent_a >= 0.7 ? "text-cg-sage-dark" :
                            stats.good_faith_scores.parent_a >= 0.4 ? "text-cg-amber-dark" : "text-cg-error"
                            }`}>
                            {Math.round(stats.good_faith_scores.parent_a * 100)}%
                          </span>
                        </div>
                        <div className="h-2 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${stats.good_faith_scores.parent_a >= 0.7 ? "bg-cg-sage" :
                              stats.good_faith_scores.parent_a >= 0.4 ? "bg-cg-amber" : "bg-cg-error"
                              }`}
                            style={{ width: `${stats.good_faith_scores.parent_a * 100}%` }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-sm mb-1">
                          <span>Parent B</span>
                          <span className={`font-medium ${stats.good_faith_scores.parent_b >= 0.7 ? "text-cg-sage-dark" :
                            stats.good_faith_scores.parent_b >= 0.4 ? "text-cg-amber-dark" : "text-cg-error"
                            }`}>
                            {Math.round(stats.good_faith_scores.parent_b * 100)}%
                          </span>
                        </div>
                        <div className="h-2 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${stats.good_faith_scores.parent_b >= 0.7 ? "bg-cg-sage" :
                              stats.good_faith_scores.parent_b >= 0.4 ? "bg-cg-amber" : "bg-cg-error"
                              }`}
                            style={{ width: `${stats.good_faith_scores.parent_b * 100}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Topic Categories */}
              {stats.topic_categories && Object.keys(stats.topic_categories).length > 0 && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <BarChart3 className="h-4 w-4" aria-hidden="true" />
                      Discussion topics
                    </CardTitle>
                    <CardDescription className="text-sm">
                      Most frequent message categories
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {Object.entries(stats.topic_categories)
                        .sort(([, a], [, b]) => b - a)
                        .slice(0, 5)
                        .map(([topic, count]) => (
                          <div key={topic} className="flex items-center justify-between">
                            <span className="text-sm capitalize">
                              {topic.replace(/_/g, " ")}
                            </span>
                            <Badge variant="secondary" className="text-xs">
                              {count}
                            </Badge>
                          </div>
                        ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Weekly Message Trend */}
              {stats.weekly_message_counts && stats.weekly_message_counts.length > 0 && (
                <Card className="md:col-span-2">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <TrendingUp className="h-4 w-4" aria-hidden="true" />
                      Messages per week
                    </CardTitle>
                    <CardDescription className="text-sm">
                      Weekly message volume over time
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div
                      className="flex items-end justify-between gap-1 h-24"
                      role="img"
                      aria-label={stats.weekly_message_counts
                        .map((w) => `${w.week}: ${w.count} messages, ${w.flagged} flagged`)
                        .join("; ")}
                    >
                      {stats.weekly_message_counts.map((week, index) => {
                        const maxCount = Math.max(...stats.weekly_message_counts!.map(w => w.count));
                        const height = maxCount > 0 ? (week.count / maxCount) * 100 : 0;
                        const flaggedHeight = maxCount > 0 ? (week.flagged / maxCount) * 100 : 0;

                        return (
                          <div key={index} className="flex-1 flex flex-col items-center">
                            <div className="w-full flex flex-col justify-end h-20 relative">
                              <div
                                className="w-full bg-cg-slate-tint rounded-t transition-all"
                                style={{ height: `${height}%` }}
                              >
                                <div
                                  className="w-full bg-cg-amber-bright rounded-t absolute bottom-0"
                                  style={{ height: `${flaggedHeight}%` }}
                                />
                              </div>
                            </div>
                            <span className="text-xs text-muted-foreground mt-1 truncate w-full text-center" aria-hidden="true">
                              {week.week}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex items-center justify-center gap-4 mt-3 text-sm" aria-hidden="true">
                      <div className="flex items-center gap-1">
                        <div className="w-3 h-3 bg-cg-slate-tint rounded" />
                        <span className="text-muted-foreground">Total</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <div className="w-3 h-3 bg-cg-amber-bright rounded" />
                        <span className="text-muted-foreground">Flagged</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* Message View - Need to fix the thread list rendering to use corrected fields */}
          <div className="grid lg:grid-cols-4 gap-4">
            {/* Thread List */}
            <Card className="lg:col-span-1">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Threads</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ScrollArea className="h-[500px]">
                  <div className="p-2 space-y-1">
                    {threads.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-4 px-2">
                        No message threads yet. Threads appear here when the parents start messaging.
                      </p>
                    ) : (
                      threads.map((thread) => (
                        <button
                          key={thread.id}
                          type="button"
                          aria-pressed={selectedThread === thread.id}
                          onClick={() => setSelectedThread(thread.id)}
                          className={`w-full p-3 rounded-lg text-left transition-colors ${selectedThread === thread.id
                            ? "bg-cg-slate-tint border border-cg-slate-tint"
                            : "hover:bg-muted/50"
                            }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-sm font-medium truncate">
                              {thread.subject || "General"}
                            </span>
                            {thread.has_interventions && (
                              <Bot className="h-3.5 w-3.5 text-cg-amber" aria-label="Includes ARIA interventions" />
                            )}
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <span className="text-xs text-muted-foreground">
                              {thread.message_count} {thread.message_count === 1 ? "message" : "messages"}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {thread.last_message_at ? `Last message ${formatTime(thread.last_message_at)}` : "No messages yet"}
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </ScrollArea>
              </CardContent>
            </Card>

            {/* Messages */}
            <Card className="lg:col-span-3">
              <CardHeader className="pb-2 border-b">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <label htmlFor="comms-search" className="block text-sm font-medium text-foreground mb-1.5">
                      Search messages
                    </label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      <Input
                        id="comms-search"
                        type="search"
                        placeholder="Words in the message"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-9"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="comms-filter" className="block text-sm font-medium text-foreground mb-1.5">
                      Show
                    </label>
                    <Select value={filterType} onValueChange={(v) => setFilterType(v as typeof filterType)}>
                      <SelectTrigger id="comms-filter" className="w-[180px]">
                        <Filter className="h-4 w-4 mr-2" aria-hidden="true" />
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All messages</SelectItem>
                        <SelectItem value="flagged">Flagged only</SelectItem>
                        <SelectItem value="rewritten">Rewritten only</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <ScrollArea className="h-[500px]">
                  <div className="p-4 space-y-4">
                    {filteredMessages.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground">
                        <MessageSquare className="h-12 w-12 mx-auto mb-3 opacity-50" aria-hidden="true" />
                        {messages.length > 0 ? (
                          <>
                            <p>No messages match this search or filter.</p>
                            <Button
                              variant="outline"
                              className="mt-3"
                              onClick={() => {
                                setSearchQuery("");
                                setFilterType("all");
                              }}
                            >
                              Clear search and filter
                            </Button>
                          </>
                        ) : (
                          <p>
                            {selectedThread
                              ? "No messages in this thread yet. Messages between the parents appear here as they are sent."
                              : "Select a thread to read its messages."}
                          </p>
                        )}
                      </div>
                    ) : (
                      filteredMessages.map((message) => (
                        <div
                          key={message.id}
                          className={`p-4 rounded-lg border ${message.sender_role === "parent_a"
                            ? "border-l-4 border-l-cg-slate bg-cg-slate-subtle/40"
                            : "border-l-4 border-l-cg-sage bg-cg-sage-subtle/40"
                            }`}
                        >
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <Badge
                                variant="outline"
                                className={
                                  message.sender_role === "parent_a"
                                    ? "border-cg-slate text-cg-slate-dark"
                                    : "border-cg-sage text-cg-sage-dark"
                                }
                              >
                                {message.sender_name}
                              </Badge>
                              {message.was_flagged && (
                                <Badge className="bg-cg-amber-subtle text-cg-amber-dark">
                                  <AlertTriangle className="h-3 w-3 mr-1" aria-hidden="true" />
                                  {message.flag_category || "Flagged"}
                                </Badge>
                              )}
                              {message.was_rewritten && (
                                <Badge className="bg-cg-slate-subtle text-cg-slate-dark">
                                  <Bot className="h-3 w-3 mr-1" aria-hidden="true" />
                                  Rewritten with ARIA
                                </Badge>
                              )}
                            </div>
                            <time dateTime={message.sent_at} className="text-sm text-muted-foreground">
                              {formatTime(message.sent_at)}
                            </time>
                          </div>

                          <p className="text-sm whitespace-pre-wrap">{message.content}</p>

                          {/* Attachments */}
                          {message.has_attachments && message.attachments && message.attachments.length > 0 && (
                            <div className="mt-3 grid grid-cols-2 gap-2">
                              {message.attachments.map((att) => (
                                <a
                                  key={att.id}
                                  href={att.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center min-h-11 p-2 bg-white border rounded-md hover:bg-muted transition-colors"
                                >
                                  <span className="mr-2 text-muted-foreground" aria-hidden="true">
                                    {att.file_type.startsWith("image/") ? (
                                      <ImageIcon className="h-4 w-4" />
                                    ) : (
                                      <FileIcon className="h-4 w-4" />
                                    )}
                                  </span>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium truncate">{att.filename}</p>
                                    <span className="text-xs text-muted-foreground uppercase">
                                      {att.file_type.split("/")[1] || "FILE"}
                                    </span>
                                  </div>
                                </a>
                              ))}
                            </div>
                          )}

                          {message.was_rewritten && message.original_content && (
                            <Collapsible
                              open={expandedMessages.has(message.id)}
                              onOpenChange={() => toggleMessageExpand(message.id)}
                            >
                              <CollapsibleTrigger asChild>
                                <Button variant="ghost" size="sm" className="mt-2">
                                  {expandedMessages.has(message.id) ? (
                                    <>
                                      <ChevronUp className="h-3 w-3 mr-1" aria-hidden="true" />
                                      Hide original wording
                                    </>
                                  ) : (
                                    <>
                                      <ChevronDown className="h-3 w-3 mr-1" aria-hidden="true" />
                                      Show original wording
                                    </>
                                  )}
                                </Button>
                              </CollapsibleTrigger>
                              <CollapsibleContent>
                                <div className="mt-2 p-3 bg-muted border border-border rounded-lg">
                                  <p className="text-sm text-muted-foreground font-medium mb-1">
                                    Original wording, before the ARIA rewrite
                                  </p>
                                  <p className="text-sm text-foreground whitespace-pre-wrap">
                                    {message.original_content}
                                  </p>
                                </div>
                              </CollapsibleContent>
                            </Collapsible>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </ScrollArea>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
