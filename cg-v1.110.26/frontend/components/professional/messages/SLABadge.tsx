"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock, AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface SLABadgeProps {
    lastMessageAt: string | null | undefined;
    /** SLA threshold in hours. Default: 24 */
    thresholdHours?: number;
    /** If true, only show when SLA is breached (not green). Default: false */
    onlyShowWarning?: boolean;
}

/**
 * SLABadge — shows time since last message with color-coded urgency.
 *
 * Green  = < thresholdHours (default 24h) — response within SLA
 * Yellow = 24-48h — approaching breach
 * Red    = > 48h — SLA breached
 *
 * If lastMessageAt is null/undefined, shows nothing.
 */
export function SLABadge({ lastMessageAt, thresholdHours = 24, onlyShowWarning = false }: SLABadgeProps) {
    // Current time, refreshed every minute so the badge stays accurate.
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(id);
    }, []);

    const status = useMemo(() => {
        if (!lastMessageAt) return null;

        const elapsedMs = now - new Date(lastMessageAt).getTime();
        const elapsedHours = elapsedMs / (1000 * 60 * 60);

        let label: string;
        let variant: "green" | "yellow" | "red";

        if (elapsedHours < thresholdHours) {
            if (onlyShowWarning) return null;
            const h = Math.floor(elapsedHours);
            const m = Math.floor((elapsedHours - h) * 60);
            label = h > 0 ? `Last message ${h} hr ${m} min ago` : `Last message ${m} min ago`;
            variant = "green";
        } else if (elapsedHours < thresholdHours * 2) {
            const h = Math.floor(elapsedHours);
            label = `${h} hours without a reply`;
            variant = "yellow";
        } else {
            const days = Math.floor(elapsedHours / 24);
            const h = Math.floor(elapsedHours % 24);
            label = days > 0
                ? `${days} ${days === 1 ? "day" : "days"} ${h} hr without a reply · past response target`
                : `${Math.floor(elapsedHours)} hours without a reply · past response target`;
            variant = "red";
        }

        return { label, variant };
    }, [lastMessageAt, thresholdHours, onlyShowWarning, now]);

    if (!status) return null;

    const styles = {
        green: "bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-tint",
        yellow: "bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-tint",
        red: "bg-cg-amber-subtle text-cg-amber-dark border-cg-amber",
    };

    return (
        <Badge variant="outline" className={`text-xs gap-1.5 flex-shrink-0 border ${styles[status.variant]}`}>
            {status.variant === "red" ? (
                <AlertCircle className="h-3 w-3" aria-hidden="true" />
            ) : (
                <Clock className="h-3 w-3" aria-hidden="true" />
            )}
            {status.label}
        </Badge>
    );
}
