"use client";

import { useState, useEffect, useRef } from "react";
import {
    Phone,
    PhoneOff,
    Mic,
    Shield,
    AlertTriangle,
    MessageSquare,
    Users,
    Settings,
    Zap,
    Clock,
    ChevronRight,
    Monitor,
    Info,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";

interface CallInterfaceProps {
    familyFileId: string;
    token: string;
    onEndCall?: () => void;
}

export function CallInterface({ familyFileId, token, onEndCall }: CallInterfaceProps) {
    // familyFileId, token and onEndCall are part of the public API; the call
    // view below is still a preview with sample data and does not use them yet.
    void familyFileId;
    void token;
    void onEndCall;

    const [isLive, setIsLive] = useState(false);
    const [duration, setDuration] = useState(0);
    const [transcripts, setTranscripts] = useState<{ sender: string, text: string, time: string }[]>([]);
    const [riskScore, setRiskScore] = useState(15);
    const scrollRef = useRef<HTMLDivElement>(null);

    // Mock duration timer
    useEffect(() => {
        let interval: ReturnType<typeof setInterval> | undefined;
        if (isLive) {
            interval = setInterval(() => setDuration(d => d + 1), 1000);
        }
        return () => clearInterval(interval);
    }, [isLive]);

    // Auto-scroll transcripts
    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [transcripts]);

    // Mock transcription stream
    useEffect(() => {
        if (!isLive) return;

        const phrases = [
            { sender: "Parent A", text: "I'm just saying, we agreed on 5 PM for the handoff." },
            { sender: "Parent B", text: "I know what we agreed on, but work was crazy today." },
            { sender: "Parent A", text: "It's always something. The kids were waiting for an hour." },
            { sender: "Parent B", text: "Don't start with the kids. You know I'm doing my best." },
            { sender: "ARIA", text: "ARIA suggests returning to the children's schedule." },
            { sender: "Parent A", text: "Fine. Let's just look at the agreement then." },
        ];

        let count = 0;
        const interval = setInterval(() => {
            if (count < phrases.length) {
                setTranscripts(prev => [...prev, { ...phrases[count], time: new Date().toLocaleTimeString([], { minute: '2-digit', second: '2-digit' }) }]);

                // Increase risk score slightly on tension
                if (count === 2 || count === 3) setRiskScore(s => Math.min(s + 20, 100));
                if (count === 4) setRiskScore(s => Math.max(s - 30, 10)); // ARIA intervened

                count++;
            }
        }, 4000);

        return () => clearInterval(interval);
    }, [isLive]);

    const formatDuration = (s: number) => {
        const mins = Math.floor(s / 60);
        const secs = s % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    const startCall = () => {
        setIsLive(true);
        setTranscripts([]);
        setRiskScore(10);
    };

    const riskLabel = riskScore > 60 ? "High" : riskScore > 30 ? "Moderate" : "Low";

    return (
        <div className="space-y-4">
            <p className="flex items-start gap-2 rounded-lg border border-border bg-cg-slate-subtle px-4 py-3 text-sm text-foreground">
                <Info className="h-4 w-4 mt-0.5 shrink-0 text-cg-slate" aria-hidden="true" />
                This is a preview of the call view with sample data. Live calls are not connected to this case yet.
            </p>
            <div className="flex flex-col lg:flex-row gap-6 h-[700px]">
                {/* Main Call View */}
                <div className="flex-1 flex flex-col gap-6 h-full">
                    {/* Call Management Header */}
                    <Card className="border-border">
                        <CardContent className="p-4 flex items-center justify-between">
                            <div className="flex items-center gap-4">
                                <div className={`h-3 w-3 rounded-full ${isLive ? 'bg-cg-error' : 'bg-muted-foreground/40'}`} aria-hidden="true" />
                                <div className="space-y-0.5">
                                    <h2 className="font-bold text-foreground">{isLive ? "Live intake session" : "Waiting for participants"}</h2>
                                    <div className="flex items-center gap-3 text-sm text-muted-foreground">
                                        <span className="flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden="true" /> <span className="sr-only">Duration</span>{formatDuration(duration)}</span>
                                        <span className="flex items-center gap-1"><Users className="h-3 w-3" aria-hidden="true" /> 2 of 2 connected</span>
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <Button variant="outline" size="sm" className="h-11">
                                    <Monitor className="h-4 w-4 mr-2" aria-hidden="true" />
                                    Share screen
                                </Button>
                                {isLive ? (
                                    <Button variant="destructive" size="sm" className="h-11 px-4" onClick={() => setIsLive(false)}>
                                        <PhoneOff className="h-4 w-4 mr-2" aria-hidden="true" />
                                        End call
                                    </Button>
                                ) : (
                                    <Button className="h-11 px-6" onClick={startCall}>
                                        <Phone className="h-4 w-4 mr-2" aria-hidden="true" />
                                        Join call
                                    </Button>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    {/* Video Grid Simulation */}
                    <div className="flex-1 grid grid-cols-2 gap-4">
                        {[
                            { name: "Parent A", role: "Petitioner" },
                            { name: "Parent B", role: "Respondent" },
                        ].map((participant) => (
                            <div key={participant.name} className="bg-cg-ink rounded-2xl relative overflow-hidden flex items-center justify-center border border-cg-ink surface-dark">
                                <div className="absolute top-4 left-4 flex items-center gap-2">
                                    <Badge className="bg-cg-ink border border-white/30 text-white font-medium">{participant.name} ({participant.role})</Badge>
                                    <div className="h-2 w-2 rounded-full bg-cg-sage-bright" aria-hidden="true" />
                                </div>
                                <Users className="h-20 w-20 text-white/30" aria-hidden="true" />
                                <div className="absolute bottom-4 right-4 flex gap-2">
                                    <Button aria-label={`Mute ${participant.name} microphone`} size="icon" variant="ghost" className="bg-cg-ink border border-white/30 text-white hover:bg-cg-ink/80 rounded-full"><Mic className="h-4 w-4" aria-hidden="true" /></Button>
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Real-time Transcription */}
                    <Card className="h-64 border-border overflow-hidden flex flex-col">
                        <CardHeader className="py-3 px-4 bg-muted/50 border-b border-border flex flex-row items-center justify-between">
                            <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
                                <MessageSquare className="h-4 w-4" aria-hidden="true" /> Live transcript
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="p-0 flex-1 overflow-hidden" ref={scrollRef}>
                            <ScrollArea className="h-full p-4">
                                <div className="space-y-4" aria-live="polite">
                                    {transcripts.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center h-40 text-muted-foreground">
                                            <Zap className="h-8 w-8 mb-2 opacity-50" aria-hidden="true" />
                                            <p className="text-sm">The transcript appears here once the parents start speaking.</p>
                                        </div>
                                    ) : (
                                        transcripts.map((t, i) => (
                                            <div key={i} className={`flex gap-3 text-sm ${t.sender === 'ARIA' ? 'bg-cg-slate-tint p-2 rounded-lg border border-cg-slate-subtle' : ''}`}>
                                                <span className={`font-bold min-w-[70px] ${t.sender === 'Parent A' ? 'text-cg-sage' : 'text-cg-slate'}`}>
                                                    {t.sender}:
                                                </span>
                                                <span className="text-foreground leading-relaxed flex-1">{t.text}</span>
                                                <span className="text-xs text-muted-foreground font-mono mt-1">{t.time}</span>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </ScrollArea>
                        </CardContent>
                    </Card>
                </div>

                {/* Sidebar Controls (Safety Shields & Metadata) */}
                <div className="w-full lg:w-80 flex flex-col gap-6">
                    {/* ARIA Safety Shield */}
                    <Card className="border-cg-slate-tint bg-card">
                        <CardHeader className="pb-3 border-b border-cg-slate-subtle">
                            <div className="flex items-center justify-between">
                                <CardTitle className="text-sm font-bold flex items-center gap-2 text-cg-slate-dark">
                                    <Shield className="h-4 w-4" aria-hidden="true" />
                                    <label htmlFor="call-aria-moderation">ARIA moderation</label>
                                </CardTitle>
                                <Switch id="call-aria-moderation" checked={isLive} disabled={!isLive} />
                            </div>
                        </CardHeader>
                        <CardContent className="p-4 space-y-6">
                            <div className="space-y-3">
                                <div className="flex justify-between items-end">
                                    <span id="call-risk-label" className="text-sm font-medium text-muted-foreground">Session conflict risk</span>
                                    <span className={`text-sm font-bold ${riskScore > 60 ? 'text-cg-error' : riskScore > 30 ? 'text-cg-amber' : 'text-cg-sage'}`}>
                                        {riskScore}% · {riskLabel}
                                    </span>
                                </div>
                                <Progress aria-labelledby="call-risk-label" value={riskScore} className={`h-2 transition-all duration-1000 ${riskScore > 60 ? '[&>div]:bg-cg-error' : riskScore > 30 ? '[&>div]:bg-cg-amber' : '[&>div]:bg-cg-sage'
                                    }`} />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <Button variant="outline" className="h-20 flex flex-col gap-2 border-border">
                                    <AlertTriangle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                    <span className="text-xs font-bold">Intervene</span>
                                </Button>
                                <Button variant="outline" className="h-20 flex flex-col gap-2 border-border">
                                    <Zap className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                    <span className="text-xs font-bold">Silent handoff</span>
                                </Button>
                            </div>

                            <div className="p-3 rounded-xl bg-cg-ink text-white space-y-2 surface-dark">
                                <p className="text-xs font-bold text-white/80">ARIA note</p>
                                <p className="text-sm leading-snug">
                                    The parents are discussing the handoff location. Related agreement section: 004-A-1.
                                </p>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Case Reference Tab */}
                    <Card className="flex-1 border-border overflow-hidden flex flex-col">
                        <Tabs defaultValue="agreements" className="flex-1 flex flex-col">
                            <TabsList className="bg-muted border-b border-border rounded-none w-full justify-start px-2 py-0 h-11">
                                <TabsTrigger value="agreements" className="text-sm h-9 data-[state=active]:bg-card">Agreements</TabsTrigger>
                                <TabsTrigger value="details" className="text-sm h-9 data-[state=active]:bg-card">Case figures</TabsTrigger>
                            </TabsList>
                            <CardContent className="p-0 flex-1 overflow-hidden">
                                <TabsContent value="agreements" className="h-full m-0">
                                    <ScrollArea className="h-[280px] p-4">
                                        <div className="space-y-3">
                                            <div className="p-2 rounded-lg border border-cg-sage-subtle bg-cg-sage-subtle/50">
                                                <h4 className="text-sm font-bold text-cg-sage-deep flex items-center justify-between">
                                                    Handoff plan A-1
                                                    <ChevronRight className="h-3 w-3" aria-hidden="true" />
                                                </h4>
                                                <p className="text-xs text-cg-sage-deep mt-1 line-clamp-2">Handoffs at Starbucks (3rd St) every Friday at 5:00 PM.</p>
                                            </div>
                                            <div className="p-2 rounded-lg border border-border">
                                                <h4 className="text-sm font-bold text-foreground flex items-center justify-between">
                                                    Holiday plan 2026
                                                    <ChevronRight className="h-3 w-3" aria-hidden="true" />
                                                </h4>
                                                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">Vacation selection requires 30 days&apos; notice.</p>
                                            </div>
                                        </div>
                                    </ScrollArea>
                                </TabsContent>
                                <TabsContent value="details" className="p-4 space-y-4 m-0">
                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="space-y-1">
                                            <p className="text-xs font-bold text-muted-foreground">Conflict level</p>
                                            <Badge variant="outline" className="text-cg-amber-dark bg-cg-amber-subtle border-cg-amber-tint">High</Badge>
                                        </div>
                                        <div className="space-y-1">
                                            <p className="text-xs font-bold text-muted-foreground">Average response time</p>
                                            <p className="text-sm font-bold text-foreground">4.2 hours</p>
                                        </div>
                                    </div>
                                    <div className="space-y-2">
                                        <p className="text-xs font-bold text-muted-foreground">Late handoffs</p>
                                        <p className="text-sm text-muted-foreground">3 late handoffs in the past 30 days.</p>
                                    </div>
                                </TabsContent>
                            </CardContent>
                        </Tabs>
                        <CardFooter className="p-3 bg-muted flex justify-center">
                            <Button variant="ghost" size="sm" className="h-11 text-sm text-muted-foreground">
                                <Settings className="h-4 w-4 mr-2" aria-hidden="true" />
                                Call settings
                            </Button>
                        </CardFooter>
                    </Card>
                </div>
            </div>
        </div>
    );
}
