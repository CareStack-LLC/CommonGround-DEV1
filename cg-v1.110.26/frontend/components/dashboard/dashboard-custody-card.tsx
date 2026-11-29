'use client';

import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import {
    getImageUrl,
    FamilyFileChild,
    custodyTimeAPI,
    CustodyTimelineResponse,
    familyFilesAPI,
    ChildCustodyStatus,
} from '@/lib/api';
import { formatInUserTimezone, isToday as isTodayTz } from '@/lib/timezone';
import { MapPin } from 'lucide-react';

// =============================================================================
// HELPERS
// =============================================================================

function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

function formatDays(minutes: number): string {
    return Math.round(minutes / (60 * 24)).toString();
}

// =============================================================================
// CHECK-IN BUTTON (compact pill)
// =============================================================================

function CheckInPill({
    onClick,
    label,
    disabled = false,
    pulse = false,
}: {
    onClick: () => void | Promise<void>;
    label: string;
    disabled?: boolean;
    pulse?: boolean;
}) {
    const [loading, setLoading] = useState(false);

    const handleClick = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (loading || disabled) return;
        try {
            setLoading(true);
            await onClick();
        } finally {
            setLoading(false);
        }
    };

    return (
        <button
            type="button"
            onClick={handleClick}
            disabled={loading || disabled}
            aria-busy={loading || undefined}
            className={`min-h-[44px] px-3 py-1.5 text-sm font-bold text-white rounded-lg transition-colors duration-200 flex-shrink-0 ${
                disabled
                    ? 'bg-cg-sage opacity-60 cursor-not-allowed'
                    : pulse
                        ? 'bg-cg-amber hover:bg-cg-amber-dark'
                        : 'bg-cg-sage hover:bg-cg-sage-dark'
            } ${loading ? 'opacity-80 cursor-wait' : ''}`}
        >
            {loading ? (
                <>
                    <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin inline-block" aria-hidden="true" />
                    <span className="sr-only">Checking in…</span>
                </>
            ) : label}
        </button>
    );
}

// =============================================================================
// MAIN COMPONENT
// =============================================================================

export function DashboardCustodyCard({
    childId,
    familyFileId,
    childData,
    onWithMe,
    refreshTrigger = 0,
}: {
    childId: string;
    familyFileId: string;
    childData?: FamilyFileChild;
    onWithMe?: (childId: string) => void | Promise<void>;
    refreshTrigger?: number;
}) {
    const { user, timezone } = useAuth();
    const [imageError, setImageError] = useState(false);
    const [loading, setLoading] = useState(true);
    const [timelineData, setTimelineData] = useState<CustodyTimelineResponse | null>(null);
    const [childStatus, setChildStatus] = useState<ChildCustodyStatus | null>(null);

    // Load data
    useEffect(() => {
        async function loadData() {
            try {
                if (!timelineData) setLoading(true);

                const [timeline, custodyStatus] = await Promise.allSettled([
                    custodyTimeAPI.getTimeline(childId, 30),
                    familyFilesAPI.getCustodyStatus(familyFileId),
                ]);

                if (timeline.status === 'fulfilled') setTimelineData(timeline.value);
                if (custodyStatus.status === 'fulfilled') {
                    const match = custodyStatus.value.children.find(c => c.child_id === childId);
                    setChildStatus(match || null);
                }
            } catch (err) {
                console.error('Failed to load custody data:', err);
            } finally {
                setLoading(false);
            }
        }
        loadData();
    }, [childId, familyFileId, refreshTrigger]);

    // Realtime subscription
    useEffect(() => {
        const channel = supabase
            .channel(`custody-updates-${childId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'custody_day_records',
                    filter: `child_id=eq.${childId}`,
                },
                () => {
                    custodyTimeAPI.getTimeline(childId, 30).then(setTimelineData);
                    familyFilesAPI.getCustodyStatus(familyFileId).then(status => {
                        const match = status.children.find(c => c.child_id === childId);
                        setChildStatus(match || null);
                    }).catch(() => {});
                }
            )
            .subscribe();

        return () => { supabase.removeChannel(channel); };
    }, [childId, familyFileId]);

    // Tick every 60s to keep countdown live; `now` is state so render stays pure
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const interval = setInterval(() => setNow(Date.now()), 60000);
        return () => clearInterval(interval);
    }, []);

    // Loading skeleton
    if (loading || !timelineData) {
        return (
            <div className="bg-card rounded-2xl border border-border p-4 animate-pulse" role="status" aria-label="Loading custody status">
                <div className="h-4 bg-muted w-2/3 rounded mb-3" />
                <div className="h-2 bg-muted rounded-full mb-6 mt-8" />
                <div className="h-4 bg-muted w-1/2 rounded" />
            </div>
        );
    }

    // Derive state
    const currentSession = timelineData.sessions.find(s => s.is_current);
    const hasCurrentSession = !!currentSession;
    const isWithYou = currentSession ? currentSession.parent_id === user?.id : false;

    // Defensive: when a parent slot is unassigned both user_id fields are
    // null. Without the explicit `user?.id` check, `null === null` silently
    // evaluates true and the card would render the OTHER parent's stats as
    // "yours" — a court-evidence hazard. We only match if the current
    // logged-in user's id is actually present in one of the slots.
    const parentAUid = timelineData.stats.parent_a?.user_id ?? null;
    const parentBUid = timelineData.stats.parent_b?.user_id ?? null;
    const isParentA = !!user?.id && parentAUid === user.id;
    const isParentB = !!user?.id && parentBUid === user.id;
    const myStats = isParentA
        ? timelineData.stats.parent_a
        : isParentB
            ? timelineData.stats.parent_b
            : timelineData.stats.parent_a; // fall back rather than crash

    // Status
    let statusColor = 'bg-cg-slate';
    let statusText = 'Unknown';

    if (hasCurrentSession) {
        if (isWithYou) {
            statusColor = 'bg-[var(--portal-primary)]';
            statusText = 'With you';
        } else {
            statusColor = 'bg-cg-slate';
            statusText = 'With the other parent';
        }
    } else {
        statusColor = 'bg-cg-amber';
        statusText = 'Waiting for check-in';
    }

    // Countdown to next exchange
    const getCountdown = (exchangeTime: string | undefined): string | null => {
        if (!exchangeTime) return null;
        const diff = new Date(exchangeTime).getTime() - now;
        if (diff <= 0) return '< 1m';
        const totalMinutes = Math.floor(diff / 60000);
        const totalHours = Math.floor(totalMinutes / 60);
        const totalDays = Math.floor(totalHours / 24);
        const remainingHours = totalHours % 24;
        const remainingMinutes = totalMinutes % 60;
        if (totalDays >= 2) return `${totalDays} days`;
        if (totalDays >= 1) return `${totalDays} day ${remainingHours}h`;
        if (totalHours >= 1) return `${totalHours}h ${remainingMinutes}m`;
        if (totalMinutes >= 1) return `${totalMinutes}m`;
        return '< 1m';
    };

    // Next exchange — use real data from custody status API
    const nextExchangeTime = childStatus?.next_exchange_time;
    const nextExchangeLocation = childStatus?.next_exchange_location;
    const nextAction = childStatus?.next_action; // 'pickup' | 'dropoff'
    const hasNextExchange = !!nextExchangeTime && new Date(nextExchangeTime).getFullYear() < 3000;

    const formatNextExchange = (time: string) => {
        const isToday = isTodayTz(time, timezone);
        const tomorrow = new Date(now + 86400000).toISOString();
        const isTomorrow = formatInUserTimezone(time, timezone, 'yyyy-MM-dd') ===
            formatInUserTimezone(tomorrow, timezone, 'yyyy-MM-dd');

        const timeStr = formatInUserTimezone(time, timezone, 'h:mm a');
        const dayStr = formatInUserTimezone(time, timezone, 'EEEE');

        if (isToday) return `Today ${timeStr}`;
        if (isTomorrow) return `Tomorrow ${timeStr}`;
        return `${dayStr} ${timeStr}`;
    };

    // Progress: (now - session_start) / (next_exchange - session_start)
    const progress = (() => {
        if (!currentSession || !nextExchangeTime) return 0;
        const start = new Date(currentSession.start_time).getTime();
        const end = new Date(nextExchangeTime).getTime();
        if (end <= start) return 0;
        return clamp(((now - start) / (end - start)) * 100, 0, 100);
    })();

    // Photo
    const photoUrl = childData?.photo_url ? getImageUrl(childData.photo_url) : null;
    const childName = childData?.first_name || '?';

    return (
        <div className={`bg-card rounded-2xl border ${!hasCurrentSession ? 'border-cg-amber/50' : 'border-border'} overflow-hidden`}>
            {/* Accent bar (status is also given in words below) */}
            <div className={`h-1.5 ${statusColor}`} aria-hidden="true" />

            <div className="px-4 pt-3 pb-4">
                {/* Top row: next exchange + With Me button */}
                <div className="flex items-start justify-between gap-2 mb-1">
                    <div className="min-w-0 flex-1">
                        {hasCurrentSession && hasNextExchange ? (
                            <>
                                <p className="text-sm text-foreground">
                                    <span className="text-cg-sage font-semibold">
                                        Next {nextAction === 'dropoff' ? 'drop-off' : nextAction || 'handoff'}:
                                    </span>{' '}
                                    <span className="font-medium">{formatNextExchange(nextExchangeTime!)}</span>
                                </p>
                                {nextExchangeLocation && (
                                    <p className="text-sm text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                                        <MapPin className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                                        {nextExchangeLocation}
                                    </p>
                                )}
                            </>
                        ) : hasCurrentSession ? (
                            <p className="text-sm text-muted-foreground">No handoffs scheduled</p>
                        ) : (
                            <p className="text-sm text-cg-amber font-medium">Waiting for check-in</p>
                        )}
                    </div>

                    {onWithMe && (
                        <CheckInPill
                            onClick={isWithYou ? () => {} : () => onWithMe(childId)}
                            label={isWithYou ? 'With me' : (!hasCurrentSession ? 'Check in' : 'With me')}
                            disabled={isWithYou}
                            pulse={!hasCurrentSession}
                        />
                    )}
                </div>

                {/* Progress bar with child photo riding it */}
                <div className="relative mt-6 mb-5" aria-hidden="true">
                    {/* Track */}
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all duration-700 ${
                                isWithYou
                                    ? 'bg-cg-sage'
                                    : hasCurrentSession
                                        ? 'bg-cg-slate/60'
                                        : 'bg-cg-amber/40'
                            }`}
                            style={{ width: `${hasCurrentSession ? Math.max(progress, 3) : 0}%` }}
                        />
                    </div>

                    {/* Child avatar riding the bar */}
                    <div
                        className="absolute -top-3.5 -translate-x-1/2 flex flex-col items-center transition-all duration-700"
                        style={{ left: `${clamp(hasCurrentSession ? progress : 5, 8, 92)}%` }}
                    >
                        <div className="w-8 h-8 rounded-full ring-2 ring-card overflow-hidden bg-muted flex items-center justify-center">
                            {photoUrl && !imageError ? (
                                <img
                                    src={photoUrl}
                                    alt=""
                                    className="w-full h-full object-cover"
                                    onError={() => setImageError(true)}
                                />
                            ) : (
                                <span className="text-xs font-bold text-cg-sage">
                                    {childName.charAt(0)}
                                </span>
                            )}
                        </div>
                        <span className="text-xs font-bold text-foreground mt-0.5 whitespace-nowrap">
                            {childName}
                        </span>
                    </div>
                </div>

                {/* Bottom stats */}
                <p className="sr-only">{childName}: {statusText}.</p>
                <div className="pt-3 border-t border-border flex items-center justify-between gap-2">
                    {hasCurrentSession && hasNextExchange ? (
                        <span className="text-sm font-semibold text-cg-amber">
                            {getCountdown(nextExchangeTime)} until {nextAction === 'pickup' || !isWithYou ? 'pickup' : 'drop-off'}
                        </span>
                    ) : (
                        <span className="text-sm text-muted-foreground">{statusText}</span>
                    )}
                    <span className="text-lg font-bold text-cg-sage">
                        {formatDays(myStats.minutes)} <span className="text-sm font-medium text-muted-foreground">days with you</span>
                    </span>
                </div>
            </div>
        </div>
    );
}
