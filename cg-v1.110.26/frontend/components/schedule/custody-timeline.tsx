'use client';

import React, { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Clock, AlertCircle } from 'lucide-react';
import { custodyTimeAPI, CustodySession, RealTimeComplianceStats } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

interface CustodyTimelineProps {
    childId: string;
    className?: string;
    compact?: boolean;
}

export function CustodyTimeline({ childId, className, compact = false }: CustodyTimelineProps) {

    // Results are keyed by child so a new childId shows the skeleton until its data arrives.
    const [result, setResult] = useState<{
        childId: string;
        sessions: CustodySession[];
        stats: RealTimeComplianceStats | null;
        error: string | null;
    } | null>(null);

    // Auto-refresh the "current session" timer every minute
    const [now, setNow] = useState(new Date());

    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        let alive = true;
        custodyTimeAPI
            .getTimeline(childId, 30)
            .then((data) => {
                if (alive) setResult({ childId, sessions: data.sessions, stats: data.stats, error: null });
            })
            .catch((err) => {
                console.error('Failed to load custody timeline', err);
                if (alive) setResult({ childId, sessions: [], stats: null, error: 'Could not load custody data' });
            });
        return () => {
            alive = false;
        };
    }, [childId]);

    const loading = !result || result.childId !== childId;
    const sessions = result?.sessions ?? [];
    const stats = result?.stats ?? null;
    const error = result?.error ?? null;

    if (loading) {
        return <CustodyTimelineSkeleton />;
    }

    if (error || !stats) {
        return (
            <Card className={className}>
                <CardContent className="p-6 text-center text-muted-foreground">
                    <AlertCircle className="mx-auto h-8 w-8 mb-2" aria-hidden="true" />
                    <p>We couldn&apos;t load the custody timeline. Refresh the page to try again.</p>
                </CardContent>
            </Card>
        );
    }

    const currentSession = sessions.find(s => s.is_current);
    const activeParentId = currentSession?.parent_id;

    // Determine if active parent is Parent A or B for display
    const isParentAActive = activeParentId === stats.parent_a.user_id;
    const activeParentName = isParentAActive ? 'Parent A' : 'Parent B'; // Ideally fetch names

    // Calculate current duration for live timer
    let currentDurationText = '';
    if (currentSession) {
        const start = parseISO(currentSession.start_time);
        const diffMinutes = (now.getTime() - start.getTime()) / (1000 * 60);
        const days = (diffMinutes / (60 * 24)).toFixed(1);
        currentDurationText = `${days} days`;
    }

    return (
        <Card className={className}>
            {!compact && (
                <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                        <CardTitle className="text-lg font-serif">Live custody time</CardTitle>
                        <Badge variant={currentSession ? "default" : "secondary"}>
                            {currentSession ? 'Tracking' : 'Not tracking'}
                        </Badge>
                    </div>
                </CardHeader>
            )}
            <CardContent className="space-y-6">
                {compact && (
                    <div className="flex justify-end mb-2">
                        <Badge variant={currentSession ? "default" : "secondary"}>
                            {currentSession ? 'Tracking' : 'Not tracking'}
                        </Badge>
                    </div>
                )}

                {/* Live Timer Status */}
                {currentSession && (
                    <div className="bg-muted p-4 rounded-lg border border-border flex items-center space-x-4">

                        <Clock className="h-6 w-6 text-cg-slate flex-shrink-0" aria-hidden="true" />
                        <div>
                            <p className="text-sm font-medium text-muted-foreground">With the children now</p>
                            <h3 className="text-xl font-bold text-foreground">
                                {activeParentName}
                                <span className="ml-2 text-cg-slate font-mono">{currentDurationText}</span>
                            </h3>
                            <p className="text-sm text-muted-foreground mt-1">
                                Started {format(parseISO(currentSession.start_time), 'MMM d')}
                            </p>
                        </div>
                    </div>
                )}

                {/* Compliance Meter */}
                <div className="space-y-4">
                    <div className="flex justify-between items-end">
                        <div className="space-y-1">
                            <span className="text-sm font-semibold text-muted-foreground">Parent A</span>
                            <div className="flex items-baseline space-x-2">
                                <span className="text-2xl font-bold text-foreground">{stats.parent_a.percentage}%</span>
                                <span className="text-sm font-medium text-muted-foreground" title="Difference from the agreed schedule">
                                    {stats.parent_a.variance > 0 ? '+' : ''}{stats.parent_a.variance}%
                                </span>
                            </div>
                        </div>

                        <div className="space-y-1 text-right">
                            <span className="text-sm font-semibold text-muted-foreground">Parent B</span>
                            <div className="flex items-baseline space-x-2 justify-end">
                                <span className="text-sm font-medium text-muted-foreground" title="Difference from the agreed schedule">
                                    {stats.parent_b.variance > 0 ? '+' : ''}{stats.parent_b.variance}%
                                </span>
                                <span className="text-2xl font-bold text-foreground">{stats.parent_b.percentage}%</span>
                            </div>
                        </div>
                    </div>

                    <div
                        className="h-4 w-full bg-muted rounded-full overflow-hidden flex"
                        role="img"
                        aria-label={`Parent A ${stats.parent_a.percentage}%, Parent B ${stats.parent_b.percentage}%`}
                    >
                        <div
                            className="bg-cg-slate h-full transition-all duration-1000 ease-out"
                            style={{ width: `${stats.parent_a.percentage}%` }}
                        />
                        <div
                            className="bg-cg-slate-light h-full transition-all duration-1000 ease-out"
                            style={{ width: `${stats.parent_b.percentage}%` }}
                        />
                    </div>
                    <div className="flex justify-between text-sm text-muted-foreground px-1">
                        <span>Agreed: {stats.parent_a.agreed_percentage}%</span>
                        <span>Agreed: {stats.parent_b.agreed_percentage}%</span>
                    </div>
                </div>

                {/* Recent stays List */}
                <div className="space-y-3 pt-4 border-t border-border">
                    <h4 className="text-sm font-medium text-foreground">Recent stays</h4>
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-2">
                        {[...sessions].reverse().slice(0, 5).map((session, idx) => (
                            <div key={idx} className="flex justify-between items-center text-sm p-2 hover:bg-muted rounded">
                                <div className="flex items-center space-x-2">
                                    <div aria-hidden="true" className={`w-2 h-2 rounded-full ${session.parent_id === stats.parent_a.user_id ? 'bg-cg-slate' : 'bg-cg-slate-light'}`} />
                                    <span className="font-medium text-foreground">
                                        {session.parent_id === stats.parent_a.user_id ? 'Parent A' : 'Parent B'}
                                    </span>
                                </div>
                                <div className="text-right">
                                    <div className="text-foreground font-medium">
                                        {(session.duration_minutes / (60 * 24)).toFixed(1)} days
                                    </div>
                                    <div className="text-sm text-muted-foreground">
                                        {format(parseISO(session.end_time), 'MMM d')}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}

function CustodyTimelineSkeleton() {
    return (
        <Card>
            <CardHeader className="pb-2">
                <Skeleton className="h-6 w-32" />
            </CardHeader>
            <CardContent className="space-y-6">
                <Skeleton className="h-24 w-full rounded-lg" />
                <div className="space-y-2">
                    <div className="flex justify-between">
                        <Skeleton className="h-8 w-16" />
                        <Skeleton className="h-8 w-16" />
                    </div>
                    <Skeleton className="h-4 w-full rounded-full" />
                </div>
            </CardContent>
        </Card>
    );
}
