"use client";

import { AlertTriangle, Clock, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

interface EventConflict {
  event_id: string;
  title: string;
  event_type: string;
  start_time: string;
  end_time: string;
  overlap_minutes: number;
}

interface ConflictWarningProps {
  conflicts: EventConflict[];
  isLoading?: boolean;
}

const formatTime = (dateStr: string) => {
  return new Date(dateStr).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
};

const formatDate = (dateStr: string) => {
  return new Date(dateStr).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
};

const formatOverlap = (minutes: number): string => {
  if (minutes < 60) {
    return `${minutes} minute${minutes !== 1 ? "s" : ""}`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (remainingMinutes === 0) {
    return `${hours} hour${hours !== 1 ? "s" : ""}`;
  }
  return `${hours}h ${remainingMinutes}m`;
};

export function ConflictWarning({ conflicts, isLoading }: ConflictWarningProps) {
  if (isLoading) {
    return (
      <Alert role="status" className="border-cg-amber-tint bg-cg-amber-subtle">
        <Loader2 className="h-4 w-4 animate-spin text-cg-amber-dark" aria-hidden="true" />
        <AlertTitle className="text-cg-amber-dark">Checking your calendar for conflicts…</AlertTitle>
        <AlertDescription className="text-cg-amber-deep">
          Looking for events that overlap this time.
        </AlertDescription>
      </Alert>
    );
  }

  if (conflicts.length === 0) {
    return null;
  }

  return (
    <Alert className="border-cg-amber-tint bg-cg-amber-subtle">
      <AlertTriangle className="h-4 w-4 text-cg-amber-dark" aria-hidden="true" />
      <AlertTitle className="text-cg-amber-dark">
        {conflicts.length === 1 ? "1 schedule conflict" : `${conflicts.length} schedule conflicts`}
      </AlertTitle>
      <AlertDescription className="text-cg-amber-deep">
        <p className="mb-3">
          This event overlaps with {conflicts.length} existing event
          {conflicts.length > 1 ? "s" : ""}. You can still save it, or choose a different time.
        </p>
        <ul className="space-y-2">
          {conflicts.map((conflict) => (
            <li
              key={conflict.event_id}
              className="flex items-start gap-3 p-2 bg-card rounded border border-cg-amber-tint"
            >
              <Clock className="h-4 w-4 mt-0.5 text-cg-amber-dark shrink-0" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <div className="font-medium text-cg-amber-dark truncate">{conflict.title}</div>
                <div className="text-sm text-cg-amber-dark">
                  {formatDate(conflict.start_time)} at {formatTime(conflict.start_time)} to{" "}
                  {formatTime(conflict.end_time)}
                </div>
                <div className="text-sm text-cg-amber-dark mt-1">
                  Overlaps by {formatOverlap(conflict.overlap_minutes)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
