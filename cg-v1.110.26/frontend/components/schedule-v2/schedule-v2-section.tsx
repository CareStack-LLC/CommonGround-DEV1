'use client';

import { useState } from 'react';
import type { FamilyFile } from '@/lib/api';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import { CustodyTracker } from './custody-tracker';
import { ChangeRequests } from './change-requests';
import { CalendarFeedCard } from './calendar-feed-card';

/**
 * Schedule-engine panels for the schedule page, each behind its family feature flag:
 * custody tracker (custody_tracker_v2), schedule changes and calendar link (schedule_v2).
 */
export function ScheduleV2Section({
  family,
  meId,
  onScheduleChanged,
}: {
  family: FamilyFile;
  meId: string | undefined;
  onScheduleChanged?: () => void;
}) {
  const { isOn } = useFamilyFeatures(family.id);
  const [timezone, setTimezone] = useState<string | undefined>();
  const [trackerVersion, setTrackerVersion] = useState(0);

  const tracker = isOn('custody_tracker_v2');
  const swaps = isOn('schedule_v2');
  if (!tracker && !swaps) return null;

  return (
    <div className="space-y-6 mb-6">
      {tracker && (
        <CustodyTracker
          key={family.id}
          family={family}
          meId={meId}
          onTimezone={setTimezone}
          refreshKey={trackerVersion}
        />
      )}
      {swaps && (
        <div className="grid gap-6 lg:grid-cols-2">
          <ChangeRequests
            family={family}
            meId={meId}
            timezone={timezone}
            onScheduleChanged={() => {
              setTrackerVersion((v) => v + 1);
              onScheduleChanged?.();
            }}
          />
          <CalendarFeedCard familyFileId={family.id} />
        </div>
      )}
    </div>
  );
}
