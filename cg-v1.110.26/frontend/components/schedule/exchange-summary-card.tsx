"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { MapPin, Clock, CalendarDays, FileText, ChevronDown, ChevronUp } from "lucide-react";
import {
  agreementsAPI,
  fetchAPI,
  APIError,
  ExchangeSummaryResponse,
  ExchangeScheduleItem,
  AgreementSection,
} from "@/lib/api";

interface ExchangeSummaryCardProps {
  familyFileId: string;
  agreementId?: string;
}

// One exchange entry in the v1 builders' exchanges / exchange_schedule arrays.
interface ExchangeEntryData {
  day_of_week?: string;
  day?: string;
  time?: string;
  pickup_time?: string;
  dropoff_time?: string;
  location?: string;
  pickup_location?: string;
  dropoff_location?: string;
}

// Exchange fields the v1/v2 agreement builders store in a section's structured_data.
interface ExchangeSectionData {
  exchanges?: ExchangeEntryData[];
  exchange_schedule?: ExchangeEntryData[];
  pickup_day?: string;
  dropoff_day?: string;
  exchange_day?: string;
  pickup_time?: string;
  dropoff_time?: string;
  exchange_time?: string;
  pickup_location?: string;
  dropoff_location?: string;
  exchange_location?: string;
  default_location?: string;
  default_exchange_location?: string;
  exchange_location_address?: string;
  transition_day?: string;
  transition_time?: string;
  schedule_pattern?: string;
  transportation_responsibility?: string;
}

/**
 * Extract exchange schedule data from agreement sections.
 * Looks at section_type "logistics" (Transportation #8) and "schedule" sections (4-7)
 * for exchange days, times, and locations.
 */
function extractExchangeFromSections(
  sections: AgreementSection[],
  agreementTitle: string
): ExchangeSummaryResponse | null {
  const relevantSections = sections.filter(
    s => s.section_type === "logistics" || s.section_type === "schedule"
  );
  if (relevantSections.length === 0) return null;

  const schedules: ExchangeScheduleItem[] = [];

  // Collect v2 flat fields across sections to merge into one exchange item
  let v2TransitionDay: string | null = null;
  let v2TransitionTime: string | null = null;
  let v2ExchangeLocation: string | null = null;
  let v2SchedulePattern: string | null = null;
  let v2Transportation: string | null = null;

  for (const section of relevantSections) {
    const sd = section.structured_data as ExchangeSectionData | undefined;
    if (!sd) continue;

    // --- V1 array-based formats ---

    // Check for exchange schedules array
    if (sd.exchanges && Array.isArray(sd.exchanges)) {
      for (const ex of sd.exchanges) {
        schedules.push({
          day_of_week: ex.day_of_week || ex.day || null,
          time: ex.time || ex.pickup_time || ex.dropoff_time || null,
          location: ex.location || ex.pickup_location || ex.dropoff_location || null,
        });
      }
    }

    // Check for exchange_schedule array
    if (sd.exchange_schedule && Array.isArray(sd.exchange_schedule)) {
      for (const ex of sd.exchange_schedule) {
        schedules.push({
          day_of_week: ex.day_of_week || ex.day || null,
          time: ex.time || null,
          location: ex.location || null,
        });
      }
    }

    // V1 pickup/dropoff fields directly on the section
    if (sd.pickup_day || sd.dropoff_day || sd.exchange_day) {
      schedules.push({
        day_of_week: sd.pickup_day || sd.dropoff_day || sd.exchange_day || null,
        time: sd.pickup_time || sd.dropoff_time || sd.exchange_time || null,
        location: sd.pickup_location || sd.dropoff_location || sd.exchange_location || sd.default_location || null,
      });
    }

    // --- V2 flat field format (parenting_time + logistics_transitions) ---

    // From parenting_time section (section_type: "schedule")
    if (sd.transition_day) v2TransitionDay = sd.transition_day;
    if (sd.transition_time) v2TransitionTime = sd.transition_time;
    if (sd.schedule_pattern) v2SchedulePattern = sd.schedule_pattern;

    // From logistics_transitions section (section_type: "logistics")
    if (sd.exchange_location) {
      // Use the address if available, otherwise format the location type
      v2ExchangeLocation = sd.exchange_location_address || formatLocation(sd.exchange_location);
    }
    if (sd.transportation_responsibility) v2Transportation = sd.transportation_responsibility;
  }

  // If we found v2 flat fields but no array-based schedules, create an exchange item
  if (schedules.length === 0 && (v2TransitionDay || v2ExchangeLocation || v2TransitionTime)) {
    const locationDisplay = v2ExchangeLocation || null;
    const dayDisplay = v2TransitionDay || null;
    const timeDisplay = v2TransitionTime || null;

    schedules.push({
      day_of_week: dayDisplay ? `${dayDisplay}${v2SchedulePattern ? ` (${formatPattern(v2SchedulePattern)})` : ''}` : (v2SchedulePattern ? formatPattern(v2SchedulePattern) : null),
      time: timeDisplay,
      location: locationDisplay,
    });
  }

  // V1 fallback: default exchange location
  if (schedules.length === 0) {
    for (const section of relevantSections) {
      const sd = section.structured_data as ExchangeSectionData | undefined;
      if (sd?.default_exchange_location) {
        schedules.push({
          day_of_week: null,
          time: null,
          location: sd.default_exchange_location,
        });
        break;
      }
    }
  }

  if (schedules.length === 0) return null;

  return {
    schedules,
    agreement_title: agreementTitle,
  };
}

/** Format exchange_location enum values into readable text */
function formatLocation(loc: string): string {
  const map: Record<string, string> = {
    school: "School",
    parent_a_home: "Parent A's home",
    parent_b_home: "Parent B's home",
    neutral_location: "Neutral location",
  };
  const text = loc.replace(/_/g, " ");
  return map[loc] || text.charAt(0).toUpperCase() + text.slice(1);
}

/** Format schedule_pattern enum values into readable text */
function formatPattern(pattern: string): string {
  const map: Record<string, string> = {
    week_on_week_off: "Week on, week off",
    "2-2-3": "2-2-3 rotation",
    every_other_weekend: "Every other weekend",
    custom: "Custom schedule",
  };
  const text = pattern.replace(/_/g, " ");
  return map[pattern] || text.charAt(0).toUpperCase() + text.slice(1);
}

export function ExchangeSummaryCard({ familyFileId, agreementId }: ExchangeSummaryCardProps) {
  const [data, setData] = useState<ExchangeSummaryResponse | null>(null);
  const hasSource = Boolean(familyFileId || agreementId);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    if (!hasSource) return;
    let cancelled = false;
    async function load() {
      try {
        if (agreementId) {
          // Fetch the full agreement with sections and extract exchange data
          const result = await agreementsAPI.get(agreementId);
          const extracted = extractExchangeFromSections(
            result.sections,
            result.agreement.title
          );
          if (!cancelled) setData(extracted);
        } else {
          // Fallback: try the exchange summary endpoint. A 404 means the family
          // has no active agreement yet — the normal empty state, not an error —
          // so the request is silent and the 404 just leaves `data` empty.
          const summary = await fetchAPI<ExchangeSummaryResponse>(
            `/agreements/family-file/${familyFileId}/exchange-summary`,
            { silent: true }
          );
          if (!cancelled) setData(summary);
        }
      } catch (err: unknown) {
        // No active agreement (404) or no exchange data: show the empty state.
        if (!(err instanceof APIError && err.status === 404)) {
          console.warn("Could not load the handoff schedule:", err);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [familyFileId, agreementId, hasSource]);

  if (loading && hasSource) {
    return (
      <div className="bg-card border border-border rounded-xl p-4 animate-pulse" role="status" aria-label="Loading your handoff schedule">
        <div className="h-5 bg-muted rounded w-48 mb-3" />
        <div className="h-4 bg-muted rounded w-64" />
      </div>
    );
  }

  if (!data || data.schedules.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl p-4">
        <div className="flex items-start gap-3">
          <FileText className="w-5 h-5 text-[var(--portal-primary)] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Handoff schedule
            </h3>
            <p className="text-sm text-muted-foreground">
              No handoff schedule yet. When an agreement with handoff terms is active, the days, times and places will show up here.
            </p>
            <Link
              href="/agreements"
              className="mt-2 inline-flex items-center min-h-11 text-sm font-medium text-[var(--portal-primary)] underline-offset-4 hover:underline"
            >
              Go to agreements
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        aria-controls="exchange-summary-details"
        className="w-full flex items-center justify-between p-4 hover:bg-muted/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <FileText className="w-5 h-5 text-[var(--portal-primary)] shrink-0" aria-hidden="true" />
          <div className="text-left">
            <h3 className="text-base font-semibold text-foreground">
              Handoff schedule
            </h3>
            {data.agreement_title && (
              <p className="text-sm text-muted-foreground">
                From: {data.agreement_title}
              </p>
            )}
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div id="exchange-summary-details" className="px-4 pb-4 space-y-3">
          {data.schedules.map((schedule, idx) => (
            <div
              key={idx}
              className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 p-3 bg-muted/50 rounded-lg"
            >
              {schedule.day_of_week && (
                <div className="flex items-center gap-2 text-sm">
                  <CalendarDays className="w-3.5 h-3.5 text-[var(--portal-primary)]" aria-hidden="true" />
                  <span className="font-medium text-foreground">
                    {schedule.day_of_week}
                  </span>
                </div>
              )}
              {schedule.time && (
                <div className="flex items-center gap-2 text-sm">
                  <Clock className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="text-muted-foreground">{schedule.time}</span>
                </div>
              )}
              {schedule.location && (
                <div className="flex items-center gap-2 text-sm">
                  <MapPin className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="text-muted-foreground">{schedule.location}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
