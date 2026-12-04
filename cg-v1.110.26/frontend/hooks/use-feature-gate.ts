'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSubscription, normaliseFeatureMap, resolveFeatureValue } from '@/contexts/subscription-context';
import { subscriptionAPI } from '@/lib/api';
import {
  canonicalPlan,
  featureLabel,
  planName,
  requiredPlan,
  valueAllows,
  type FeatureValue,
} from '@/lib/plans';

interface FeatureGateOptions {
  /**
   * Resolve against a family file: the family is covered by the best plan
   * either parent holds, so a co-parent's subscription counts.
   */
  familyFileId?: string | null;
}

interface FamilyResolution {
  tier: string;
  features: Record<string, FeatureValue>;
}

/**
 * Family-resolved plan, fetched once per family file id and shared by every
 * hook on the page.
 */
const familyCache = new Map<string, Promise<FamilyResolution | null>>();

function loadFamilyFeatures(familyFileId: string): Promise<FamilyResolution | null> {
  let pending = familyCache.get(familyFileId);
  if (!pending) {
    pending = subscriptionAPI
      .getFeatures(familyFileId)
      .then((r) => ({ tier: canonicalPlan(r?.tier), features: normaliseFeatureMap(r?.features) }))
      .catch(() => {
        familyCache.delete(familyFileId);
        return null;
      });
    familyCache.set(familyFileId, pending);
  }
  return pending;
}

/** Forget cached family plans (e.g. after an upgrade). */
export function clearFamilyFeatureCache(): void {
  familyCache.clear();
}

function useFamilyResolution(familyFileId: string | null | undefined, ownTier: string): {
  resolution: FamilyResolution | null;
  loading: boolean;
} {
  const [state, setState] = useState<{ id: string; resolution: FamilyResolution | null } | null>(null);

  useEffect(() => {
    if (!familyFileId) return;
    let cancelled = false;
    loadFamilyFeatures(familyFileId).then((resolution) => {
      if (!cancelled) setState({ id: familyFileId, resolution });
    });
    return () => {
      cancelled = true;
    };
    // ownTier: refetch after the user's own plan changes.
  }, [familyFileId, ownTier]);

  if (!familyFileId) return { resolution: null, loading: false };
  const ready = state?.id === familyFileId;
  return { resolution: ready ? state!.resolution : null, loading: !ready };
}

interface UseFeatureGateResult {
  /** Whether the plan includes this feature (the server still enforces it). */
  hasAccess: boolean;
  /** The plan that unlocks this feature (null if it is free or unknown). */
  requiredTier: 'plus' | 'complete' | null;
  /** Display name of the required plan */
  requiredTierDisplayName: string;
  /** The plan that applies */
  currentTier: string;
  /** Display name of the plan that applies */
  currentTierDisplayName: string;
  /** Whether plan data is still loading */
  isLoading: boolean;
  /** Display name of the feature */
  featureDisplayName: string;
  /** Raw value (bool, number or string) of the feature on the plan */
  value: FeatureValue;
}

/**
 * Whether the user's plan includes a feature. Values come from the server's
 * /subscriptions/features map, falling back to the shared plan matrix
 * (`lib/plans`). Show an upgrade prompt when `hasAccess` is false; never
 * hide a feature silently.
 *
 * @example
 *   const { hasAccess, requiredTier } = useFeatureGate('kidspace', { familyFileId });
 */
export function useFeatureGate(feature: string, options: FeatureGateOptions = {}): UseFeatureGateResult {
  const { features, tier, isLoading } = useSubscription();
  const { resolution, loading: familyLoading } = useFamilyResolution(options.familyFileId, tier);

  return useMemo(() => {
    const effectiveTier = resolution?.tier ?? tier;
    const value = resolution
      ? resolveFeatureValue(resolution.features, resolution.tier, feature)
      : resolveFeatureValue(features, tier, feature);
    const req = requiredPlan(feature);
    const requiredTier = req === 'plus' || req === 'complete' ? req : null;

    return {
      hasAccess: valueAllows(value),
      requiredTier,
      requiredTierDisplayName: requiredTier ? planName(requiredTier) : '',
      currentTier: effectiveTier,
      currentTierDisplayName: planName(effectiveTier),
      isLoading: isLoading || familyLoading,
      featureDisplayName: featureLabel(feature),
      value,
    };
  }, [feature, features, tier, resolution, isLoading, familyLoading]);
}

interface UseLimitGateResult {
  /** Current limit for this feature */
  limit: number;
  /** Whether user can add more (currentCount < limit) */
  canAddMore: boolean;
  /** Whether user has reached the limit */
  atLimit: boolean;
  /** Whether user is over the limit (e.g. after a downgrade) */
  overLimit: boolean;
  /** Remaining capacity */
  remaining: number;
  /** Whether plan data is still loading */
  isLoading: boolean;
  /** The plan that applies */
  currentTier: string;
  /** The plan that unlocks this limit */
  requiredTier: 'plus' | 'complete' | null;
}

/**
 * Numeric plan limits (e.g. circle_contacts_limit, family_files_limit).
 *
 * @example
 *   const { canAddMore, limit } = useLimitGate('circle_contacts_limit', contacts.length, { familyFileId });
 */
export function useLimitGate(
  feature: string,
  currentCount: number,
  options: FeatureGateOptions = {},
): UseLimitGateResult {
  const gate = useFeatureGate(feature, options);

  return useMemo(() => {
    const limit = typeof gate.value === 'number' ? gate.value : 0;
    return {
      limit,
      canAddMore: currentCount < limit,
      atLimit: currentCount === limit,
      overLimit: currentCount > limit,
      remaining: Math.max(0, limit - currentCount),
      isLoading: gate.isLoading,
      currentTier: gate.currentTier,
      requiredTier: gate.requiredTier,
    };
  }, [gate, currentCount]);
}
