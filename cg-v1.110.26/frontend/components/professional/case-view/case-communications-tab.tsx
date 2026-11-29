"use client";

import { useState, useEffect } from "react";
import {
    MessageSquare,
    Search,
    Clock,
    AlertTriangle,
    RefreshCw,
    Plus,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MessageComposer } from "@/components/professional/message-composer";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface Message {
    id: string;
    sender_name: string;
    sender_id: string;
    recipient_name: string;
    content: string;
    sent_at: string;
    flagged_by_aria: boolean;
    aria_risk_score?: number;
    aria_flag_category?: string;
    is_professional_viewed: boolean;
}

async function loadMessages(familyFileId: string, token: string): Promise<Message[]> {
    try {
        const response = await fetch(
            `${API_BASE}/api/v1/professional/cases/${familyFileId}/communications`,
            { headers: { Authorization: `Bearer ${token}` } }
        );
        if (response.ok) {
            const data = await response.json();
            return data.items || [];
        }
    } catch (error) {
        console.error("Error fetching communications:", error);
    }
    return [];
}

function formatFullDateTime(value: string): string {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "Date not recorded";
    return d.toLocaleString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

function humanize(value: string): string {
    const text = value.replace(/_/g, " ").trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
}

export function CaseCommunicationsTab({ familyFileId, token }: { familyFileId: string, token: string }) {
    const [messages, setMessages] = useState<Message[]>([]);
    const [reloadCount, setReloadCount] = useState(0);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const requestKey = `${familyFileId}:${token}:${reloadCount}`;
    const isLoading = loadedKey !== requestKey;
    const [searchQuery, setSearchQuery] = useState("");
    const [filterFlagged, setFilterFlagged] = useState(false);
    const [isComposing, setIsComposing] = useState(false);

    useEffect(() => {
        if (!token || !familyFileId) return;
        let cancelled = false;
        loadMessages(familyFileId, token).then((result) => {
            if (cancelled) return;
            setMessages(result);
            setLoadedKey(requestKey);
        });
        return () => {
            cancelled = true;
        };
    }, [familyFileId, token, requestKey]);

    const refresh = () => setReloadCount((n) => n + 1);

    const filteredMessages = messages.filter((msg) => {
        const matchesSearch = msg.content.toLowerCase().includes(searchQuery.toLowerCase()) ||
            msg.sender_name.toLowerCase().includes(searchQuery.toLowerCase());
        const matchesFlag = filterFlagged ? msg.flagged_by_aria : true;
        return matchesSearch && matchesFlag;
    });
    const hasFilters = searchQuery.trim() !== "" || filterFlagged;

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between gap-4">
                <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
                    <MessageSquare className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                    Case communications
                </h3>
                {!isComposing && (
                    <Button type="button" onClick={() => setIsComposing(true)}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        New message
                    </Button>
                )}
            </div>

            {isComposing && (
                <MessageComposer
                    familyFileId={familyFileId}
                    token={token}
                    onCancel={() => setIsComposing(false)}
                    onSuccess={() => {
                        setIsComposing(false);
                        refresh();
                    }}
                />
            )}

            <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-end justify-between">
                <div className="flex items-end gap-2 w-full sm:w-auto">
                    <div className="flex-1 sm:w-64 space-y-1">
                        <Label htmlFor="case-comms-search" className="text-sm font-semibold text-foreground">
                            Search messages
                        </Label>
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            <Input
                                id="case-comms-search"
                                type="search"
                                placeholder="Sender or message text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="pl-9"
                            />
                        </div>
                    </div>
                    <Button
                        type="button"
                        variant={filterFlagged ? "warning" : "outline"}
                        aria-pressed={filterFlagged}
                        onClick={() => setFilterFlagged(!filterFlagged)}
                    >
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Flagged only
                    </Button>
                </div>
                <Button type="button" variant="ghost" onClick={refresh}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Refresh messages
                </Button>
            </div>

            {isLoading ? (
                <div className="flex items-center justify-center gap-3 py-12" role="status">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-muted-foreground" aria-hidden="true" />
                    <span className="text-sm text-muted-foreground">Loading case messages…</span>
                </div>
            ) : filteredMessages.length > 0 ? (
                <div className="space-y-4">
                    <p className="text-sm text-muted-foreground">
                        {filteredMessages.length} of {messages.length} {messages.length === 1 ? "message" : "messages"} shown
                    </p>
                    <ul className="space-y-4">
                        {filteredMessages.map((msg) => (
                            <li key={msg.id}>
                                <MessageCard message={msg} />
                            </li>
                        ))}
                    </ul>
                </div>
            ) : (
                <div className="text-center py-12 bg-muted rounded-xl border border-dashed border-border">
                    <MessageSquare className="h-12 w-12 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
                    {hasFilters ? (
                        <>
                            <p className="text-foreground font-medium mb-4">No messages match this search or filter.</p>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    setSearchQuery("");
                                    setFilterFlagged(false);
                                }}
                            >
                                Clear search and filter
                            </Button>
                        </>
                    ) : (
                        <>
                            <p className="text-foreground font-medium mb-4">
                                No messages yet. Messages on this case will appear here.
                            </p>
                            <Button type="button" variant="outline" size="sm" onClick={() => setIsComposing(true)}>
                                New message
                            </Button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

function MessageCard({ message }: { message: Message }) {
    const risk = message.aria_risk_score;
    return (
        <Card className={`overflow-hidden border-border ${message.flagged_by_aria ? "border-l-4 border-l-cg-amber" : ""}`}>
            <CardContent className="p-4">
                <div className="flex items-start justify-between gap-4 mb-3">
                    <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground text-xs font-bold" aria-hidden="true">
                            {message.sender_name.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <span className="font-semibold text-sm text-foreground">{message.sender_name}</span>
                                <span className="text-muted-foreground" aria-hidden="true">→</span>
                                <span className="sr-only">to</span>
                                <span className="text-sm text-muted-foreground">{message.recipient_name}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                                <Clock className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                                <time dateTime={message.sent_at} className="text-xs text-muted-foreground">
                                    {formatFullDateTime(message.sent_at)}
                                </time>
                            </div>
                        </div>
                    </div>
                    {message.flagged_by_aria && (
                        <Badge className="bg-cg-amber-subtle text-cg-amber-dark hover:bg-cg-amber-subtle border-border text-xs">
                            ARIA flag: {message.aria_flag_category ? humanize(message.aria_flag_category) : "Flagged"}
                        </Badge>
                    )}
                </div>

                <blockquote className="bg-muted rounded-lg p-3 text-sm text-foreground leading-relaxed">
                    {message.content}
                </blockquote>

                {message.flagged_by_aria && typeof risk === "number" && risk > 0 && (
                    <div className="mt-3 flex items-center gap-2">
                        <div
                            className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden"
                            role="meter"
                            aria-label="ARIA risk score"
                            aria-valuenow={risk}
                            aria-valuemin={0}
                            aria-valuemax={10}
                        >
                            <div className="h-full bg-cg-amber" style={{ width: `${Math.min(100, risk * 10)}%` }} />
                        </div>
                        <span className="text-xs font-bold text-cg-amber-dark">Risk score: {risk}/10</span>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
