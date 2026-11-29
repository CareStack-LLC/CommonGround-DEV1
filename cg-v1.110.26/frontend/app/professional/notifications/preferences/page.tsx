"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
    ArrowLeft, Mail, Bell, Smartphone, MessageSquare,
    Moon, Save, Settings2,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useProfessionalAuth } from "../../layout";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
type Channel = "email" | "in_app" | "push" | "sms";
type NotifType = "intake_pending" | "access_request" | "court_event" | "message" | "compliance" | "task_due";

interface ChannelPref { email: boolean; in_app: boolean; push: boolean; sms: boolean; }
interface Prefs {
    channel_prefs: Record<NotifType, ChannelPref>;
    quiet_hours_enabled: boolean;
    quiet_hours_start: string;
    quiet_hours_end: string;
    weekend_mode: "normal" | "urgent_only" | "off";
}

const DEFAULT_PREFS: Prefs = {
    channel_prefs: {
        intake_pending: { email: true, in_app: true, push: true, sms: false },
        access_request: { email: true, in_app: true, push: true, sms: false },
        court_event: { email: true, in_app: true, push: true, sms: true },
        message: { email: false, in_app: true, push: true, sms: false },
        compliance: { email: true, in_app: true, push: false, sms: false },
        task_due: { email: false, in_app: true, push: true, sms: false },
    },
    quiet_hours_enabled: false,
    quiet_hours_start: "22:00",
    quiet_hours_end: "07:00",
    weekend_mode: "normal",
};

const TYPE_LABELS: Record<NotifType, string> = {
    intake_pending: "New intake submissions",
    access_request: "Case invitations",
    court_event: "Court events and hearings",
    message: "New messages",
    compliance: "Compliance alerts",
    task_due: "Task due reminders",
};

const CHANNEL_ICONS: Record<Channel, React.ReactNode> = {
    email: <Mail className="h-4 w-4" aria-hidden="true" />,
    in_app: <Bell className="h-4 w-4" aria-hidden="true" />,
    push: <Smartphone className="h-4 w-4" aria-hidden="true" />,
    sms: <MessageSquare className="h-4 w-4" aria-hidden="true" />,
};

const CHANNEL_LABELS: Record<Channel, string> = {
    email: "Email",
    in_app: "In-app",
    push: "Push",
    sms: "SMS",
};

const NOTIF_TYPES: NotifType[] = [
    "intake_pending",
    "access_request",
    "court_event",
    "message",
    "compliance",
    "task_due",
];
const CHANNELS: Channel[] = ["email", "in_app", "push", "sms"];

// ─────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────
export default function NotificationPreferencesPage() {
    const { token } = useProfessionalAuth();
    const { toast } = useToast();

    const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (!token) return;
        const load = async () => {
            setIsLoading(true);
            try {
                const res = await fetch(
                    `${API_BASE}/api/v1/professional/notifications/preferences`,
                    { headers: { Authorization: `Bearer ${token}` } }
                );
                if (res.ok) setPrefs(await res.json());
                else setPrefs(DEFAULT_PREFS);
            } catch {
                setPrefs(DEFAULT_PREFS);
            } finally {
                setIsLoading(false);
            }
        };
        load();
    }, [token]);

    const toggleChannel = (type: NotifType, channel: Channel) => {
        setPrefs(p => ({
            ...p,
            channel_prefs: {
                ...p.channel_prefs,
                [type]: {
                    ...p.channel_prefs[type],
                    [channel]: !p.channel_prefs[type][channel],
                },
            },
        }));
    };

    const handleSave = async () => {
        if (!token) return;
        setIsSaving(true);
        try {
            const res = await fetch(
                `${API_BASE}/api/v1/professional/notifications/preferences`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify(prefs),
                }
            );
            if (res.ok) {
                toast({ title: "Notification preferences saved." });
            } else {
                toast({ title: "We couldn't save your preferences", description: "Try again in a moment.", variant: "destructive" });
            }
        } catch {
            toast({ title: "We couldn't save your preferences", description: "Check your connection and try again.", variant: "destructive" });
        } finally {
            setIsSaving(false);
        }
    };

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 min-h-[50vh]" role="status">
                <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-cg-sage" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">Loading your notification preferences…</p>
            </div>
        );
    }

    return (
        <div className="max-w-3xl mx-auto space-y-6">
            {/* Header */}
            <div className="flex items-center gap-3">
                <Link
                    href="/professional/notifications"
                    className={cn(buttonVariants({ variant: "ghost" }), "gap-1.5 text-sm text-muted-foreground hover:text-foreground")}
                >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to notifications
                </Link>
                <span className="text-muted-foreground" aria-hidden="true">/</span>
                <h1 className="font-serif text-xl font-bold text-foreground flex items-center gap-2">
                    <Settings2 className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                    Notification preferences
                </h1>
            </div>

            {/* Channel matrix */}
            <Card className="border-border">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Notification channels</CardTitle>
                    <CardDescription>Choose how you receive each type of notification.</CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    <table className="w-full">
                        <caption className="sr-only">Delivery channel for each notification type</caption>
                        <thead>
                            <tr className="border-b border-border">
                                <th scope="col" className="text-left pb-3 pr-4 text-sm font-semibold text-muted-foreground w-1/2">
                                    Notification type
                                </th>
                                {CHANNELS.map(ch => (
                                    <th key={ch} scope="col" className="pb-3 px-3 text-center">
                                        <div className="flex flex-col items-center gap-1">
                                            <div className="text-muted-foreground">{CHANNEL_ICONS[ch]}</div>
                                            <span className="text-sm font-semibold text-muted-foreground">{CHANNEL_LABELS[ch]}</span>
                                        </div>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {NOTIF_TYPES.map(type => (
                                <tr key={type} className="hover:bg-muted/50 transition-colors">
                                    <th scope="row" className="py-3 pr-4 text-left text-sm font-medium text-foreground">
                                        {TYPE_LABELS[type]}
                                    </th>
                                    {CHANNELS.map(ch => (
                                        <td key={ch} className="py-3 px-3 text-center">
                                            <label htmlFor={`pref-${type}-${ch}`} className="sr-only">
                                                {`${CHANNEL_LABELS[ch]} for ${TYPE_LABELS[type].toLowerCase()}`}
                                            </label>
                                            <Switch
                                                id={`pref-${type}-${ch}`}
                                                checked={prefs.channel_prefs[type][ch]}
                                                onCheckedChange={() => toggleChannel(type, ch)}
                                            />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </CardContent>
            </Card>

            {/* Quiet Hours */}
            <Card className="border-border">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base flex items-center gap-2">
                        <Moon className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                        Quiet hours
                    </CardTitle>
                    <CardDescription>Hold push and SMS notifications during the hours you set.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                        <Label htmlFor="quiet-hours-enabled" className="text-sm font-medium text-foreground">Turn on quiet hours</Label>
                        <Switch
                            id="quiet-hours-enabled"
                            checked={prefs.quiet_hours_enabled}
                            onCheckedChange={v => setPrefs(p => ({ ...p, quiet_hours_enabled: v }))}
                        />
                    </div>

                    {prefs.quiet_hours_enabled && (
                        <div className="flex items-center gap-4 pl-4">
                            <div className="flex items-center gap-2">
                                <Label htmlFor="quiet-hours-start" className="text-sm text-muted-foreground w-10">From</Label>
                                <input id="quiet-hours-start"
                                    type="time"
                                    value={prefs.quiet_hours_start}
                                    onChange={(e) => setPrefs(p => ({ ...p, quiet_hours_start: e.target.value }))}
                                    className="h-11 px-3 text-sm border border-border rounded-xl bg-card text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                                />
                            </div>
                            <div className="flex items-center gap-2">
                                <Label htmlFor="quiet-hours-end" className="text-sm text-muted-foreground w-10">Until</Label>
                                <input id="quiet-hours-end"
                                    type="time"
                                    value={prefs.quiet_hours_end}
                                    onChange={(e) => setPrefs(p => ({ ...p, quiet_hours_end: e.target.value }))}
                                    className="h-11 px-3 text-sm border border-border rounded-xl bg-card text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                                />
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Weekend Mode */}
            <Card className="border-border">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Weekend mode</CardTitle>
                    <CardDescription>Choose which notifications reach you on Saturdays and Sundays.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                    <Label htmlFor="weekend-mode" className="text-sm font-medium text-foreground">Weekend delivery</Label>
                    <Select
                        value={prefs.weekend_mode}
                        onValueChange={(v) => setPrefs(p => ({ ...p, weekend_mode: v as Prefs["weekend_mode"] }))}
                    >
                        <SelectTrigger id="weekend-mode" className="w-64 h-11">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="normal">Normal (all notifications)</SelectItem>
                            <SelectItem value="urgent_only">Urgent only</SelectItem>
                            <SelectItem value="off">Off (no notifications)</SelectItem>
                        </SelectContent>
                    </Select>
                </CardContent>
            </Card>

            {/* Save */}
            <div className="flex justify-end">
                <Button
                    onClick={handleSave}
                    disabled={isSaving}
                    className="gap-2"
                >
                    <Save className="h-4 w-4" aria-hidden="true" />
                    {isSaving ? "Saving preferences…" : "Save preferences"}
                </Button>
            </div>
        </div>
    );
}
