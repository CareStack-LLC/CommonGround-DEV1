'use client';

import { useEffect, useState } from 'react';
import { fetchAPI } from '@/lib/api';

/** Per-family features rolled out with feature flags (backend: services/feature_flags.py). */
export type FamilyFeature =
  | 'schedule_v2'
  | 'custody_tracker_v2'
  | 'checkin_enforcement'
  | 'supervised_visits'
  | 'kidspace_v2'
  | 'expense_approval';

type Features = Partial<Record<FamilyFeature, boolean>>;

const cache = new Map<string, Promise<Features>>();

function load(familyFileId: string): Promise<Features> {
  let p = cache.get(familyFileId);
  if (!p) {
    p = fetchAPI<{ features: Features }>(`/family-files/${familyFileId}/features`, { silent: true })
      .then((r) => r.features)
      .catch(() => {
        cache.delete(familyFileId);
        return {};
      });
    cache.set(familyFileId, p);
  }
  return p;
}

/**
 * Which flagged features are on for a family. While loading, or if the
 * request fails, every feature reads as off, so new screens stay hidden
 * rather than showing something the backend will refuse.
 */
export function useFamilyFeatures(familyFileId: string | null | undefined) {
  const [features, setFeatures] = useState<Features>({});
  const [loading, setLoading] = useState(Boolean(familyFileId));

  useEffect(() => {
    let alive = true;
    if (!familyFileId) {
      setFeatures({});
      setLoading(false);
      return;
    }
    setLoading(true);
    load(familyFileId).then((f) => {
      if (alive) {
        setFeatures(f);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, [familyFileId]);

  return {
    loading,
    features,
    isOn: (name: FamilyFeature) => features[name] === true,
  };
}
