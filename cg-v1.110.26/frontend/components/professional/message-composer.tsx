"use client";

import { useState, useEffect, useId } from "react";
import Link from "next/link";
import {
    Send,
    X,
    Layout,
    User,
    ChevronDown,
    Loader2,
    CheckCircle2,
    AlertCircle,
    Plus,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
    DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/hooks/use-toast";

interface Template {
    id: string;
    name: string;
    template_type: string;
    description?: string;
}

interface ParentInfo {
    id: string;
    first_name: string;
    last_name?: string;
}

interface ComposerCaseData {
    parent_a_info?: ParentInfo | null;
    parent_b_info?: ParentInfo | null;
}

interface MessageComposerProps {
    familyFileId: string;
    token: string;
    initialRecipient?: string;
    onSuccess?: () => void;
    onCancel?: () => void;
}

export function MessageComposer({
    familyFileId,
    token,
    initialRecipient,
    onSuccess,
    onCancel
}: MessageComposerProps) {
    const [templates, setTemplates] = useState<Template[]>([]);
    const [recipient, setRecipient] = useState(initialRecipient || "");
    const [subject, setSubject] = useState("");
    const [content, setContent] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const [isInjecting, setIsInjecting] = useState(false);
    const [caseData, setCaseData] = useState<ComposerCaseData | null>(null);
    const uid = useId();
    const subjectId = `${uid}-subject`;
    const contentId = `${uid}-content`;
    const recipientLabelId = `${uid}-recipient`;

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        const fetchData = async () => {
            try {
                // Fetch case info for recipient details
                const caseRes = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/v1/family-files/${familyFileId}`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                if (caseRes.ok) {
                    const data: ComposerCaseData = await caseRes.json();
                    if (!cancelled) setCaseData(data);
                }

                // Fetch email templates
                const templateRes = await fetch(
                    `${process.env.NEXT_PUBLIC_API_URL}/api/v1/professional/templates?template_type=email_template`,
                    { headers: { Authorization: `Bearer ${token}` } }
                );
                if (templateRes.ok) {
                    const data: Template[] = await templateRes.json();
                    if (!cancelled) setTemplates(data);
                }
            } catch (error) {
                console.error("Error fetching composer data:", error);
            }
        };
        fetchData();
        return () => {
            cancelled = true;
        };
    }, [familyFileId, token]);

    const handleApplyTemplate = async (templateId: string) => {
        setIsInjecting(true);
        try {
            const response = await fetch(
                `${process.env.NEXT_PUBLIC_API_URL}/api/v1/professional/templates/${templateId}/preview?family_file_id=${familyFileId}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (response.ok) {
                const data: { subject?: string; body?: string } = await response.json();
                setSubject(data.subject || "");
                setContent(data.body || "");
                toast({ title: "Template applied. Case details were filled in." });
            } else {
                toast({
                    title: "We couldn't apply this template",
                    description: "Try again, or write the message yourself.",
                    variant: "destructive",
                });
            }
        } catch {
            toast({
                title: "We couldn't apply this template",
                description: "Check your connection and try again.",
                variant: "destructive",
            });
        } finally {
            setIsInjecting(false);
        }
    };

    const handleSendMessage = async () => {
        if (!recipient || !content) {
            toast({ title: "Choose a recipient and write a message to send.", variant: "destructive" });
            return;
        }

        setIsLoading(true);
        try {
            const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/v1/professional/messages`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                    recipient_id: recipient,
                    subject,
                    content,
                    family_file_id: familyFileId
                })
            });

            if (response.ok) {
                toast({ title: "Message sent." });
                if (onSuccess) onSuccess();
            } else {
                toast({
                    title: "We couldn't send this message",
                    description: "Your text is still here. Try again in a moment.",
                    variant: "destructive",
                });
            }
        } catch {
            toast({
                title: "We couldn't send this message",
                description: "Check your connection and try again. Your text is still here.",
                variant: "destructive",
            });
        } finally {
            setIsLoading(false);
        }
    };

    const parents = [caseData?.parent_a_info, caseData?.parent_b_info].filter(
        (p): p is ParentInfo => Boolean(p)
    );

    return (
        <Card className="border-border overflow-hidden">
            <CardHeader className="bg-muted border-b border-border py-4">
                <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground">
                        <Send className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        New message
                    </CardTitle>
                    <div className="flex items-center gap-2">
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="sm" className="h-11 text-sm border-border">
                                    <Layout className="h-3 w-3 mr-2" aria-hidden="true" />
                                    Apply template
                                    <ChevronDown className="h-3 w-3 ml-2" aria-hidden="true" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-64">
                                <DropdownMenuLabel>Email templates</DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                {templates.length > 0 ? (
                                    templates.map(t => (
                                        <DropdownMenuItem key={t.id} onClick={() => handleApplyTemplate(t.id)}>
                                            <div>
                                                <div className="font-medium">{t.name}</div>
                                                {t.description && (
                                                    <div className="text-xs text-muted-foreground line-clamp-1">{t.description}</div>
                                                )}
                                            </div>
                                        </DropdownMenuItem>
                                    ))
                                ) : (
                                    <div className="px-2 py-3 text-center text-sm text-muted-foreground">
                                        No email templates yet. Templates your firm creates appear here.
                                    </div>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem asChild className="text-cg-sage font-medium">
                                    <Link href="/professional/firm/templates">
                                        <Plus className="h-3 w-3 mr-2" aria-hidden="true" />
                                        Create template
                                    </Link>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        {onCancel && (
                            <Button aria-label="Close message" variant="ghost" size="icon" onClick={onCancel}>
                                <X className="h-4 w-4" aria-hidden="true" />
                            </Button>
                        )}
                    </div>
                </div>
            </CardHeader>

            <CardContent className="p-4 space-y-4">
                {/* Recipient */}
                <div className="space-y-1.5" role="group" aria-labelledby={recipientLabelId}>
                    <p id={recipientLabelId} className="text-sm font-medium text-foreground flex items-center gap-1.5">
                        <User className="h-3 w-3" aria-hidden="true" />
                        Recipient
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {parents.length === 0 && (
                            <p className="text-sm text-muted-foreground">
                                {caseData === null
                                    ? "Loading the parents in this case…"
                                    : "No parents are linked to this case yet."}
                            </p>
                        )}
                        {parents.map((parent) => {
                            const selected = recipient === parent.id;
                            return (
                                <button
                                    key={parent.id}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => setRecipient(parent.id)}
                                    className={`flex min-h-11 items-center gap-2 px-3 py-1.5 rounded-full border text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2 ${selected
                                        ? "bg-cg-sage-subtle border-cg-sage text-cg-sage-deep font-bold"
                                        : "bg-card border-border text-foreground hover:border-cg-sage/40"
                                        }`}
                                >
                                    <span className="h-5 w-5 rounded-full bg-cg-sage-subtle flex items-center justify-center text-xs" aria-hidden="true">
                                        {parent.first_name?.[0]}
                                    </span>
                                    {parent.first_name} {parent.last_name}
                                    {selected && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Subject */}
                <div className="space-y-1.5">
                    <label htmlFor={subjectId} className="text-sm font-medium text-foreground">
                        Subject (optional)
                    </label>
                    <Input
                        id={subjectId}
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        className="h-11 border-border"
                    />
                </div>

                {/* Content */}
                <div className="space-y-1.5">
                    <label htmlFor={contentId} className="text-sm font-medium text-foreground">
                        Message
                    </label>
                    <div className="relative">
                        <Textarea
                            id={contentId}
                            className="min-h-[200px] border-border resize-none"
                            value={content}
                            onChange={(e) => setContent(e.target.value)}
                            aria-busy={isInjecting}
                        />
                        {isInjecting && (
                            <div className="absolute inset-0 bg-card/80 flex items-center justify-center z-10 rounded-md" role="status">
                                <div className="bg-card px-4 py-2 rounded-lg border border-border flex items-center gap-3">
                                    <Loader2 className="h-4 w-4 text-cg-sage animate-spin" aria-hidden="true" />
                                    <span className="text-sm font-medium text-foreground">Filling in case details…</span>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </CardContent>

            <CardFooter className="bg-muted border-t border-border py-4 flex justify-between items-center">
                <div className="text-sm text-muted-foreground flex items-center gap-1.5">
                    <AlertCircle className="h-3 w-3" aria-hidden="true" />
                    Messages are kept as part of the case record.
                </div>
                <div className="flex gap-2">
                    {onCancel && (
                        <Button variant="ghost" size="sm" className="h-11" onClick={onCancel} disabled={isLoading}>
                            Discard message
                        </Button>
                    )}
                    <Button
                        className="h-11 min-w-[120px]"
                        size="sm"
                        onClick={handleSendMessage}
                        disabled={isLoading || !recipient || !content}
                    >
                        {isLoading ? (
                            <>
                                <Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden="true" />
                                Sending message…
                            </>
                        ) : (
                            <>
                                <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                                Send message
                            </>
                        )}
                    </Button>
                </div>
            </CardFooter>
        </Card>
    );
}
