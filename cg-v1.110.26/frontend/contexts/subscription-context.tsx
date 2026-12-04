'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { subscriptionAPI, SubscriptionStatus } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  canonicalFeature,
  canonicalPlan,
  FEATURE_LABELS,
  featureLabel,
  LEGACY_FEATURE_ALIASES,
  limit,
  planName,
  planRank,
  requiredPlan,
  valueAllows,
  type FeatureValue,
} from '@/lib/plans';

/** Display names for features (from the single plan data file). */
export const FEATURE_DISPLAY_NAMES: Record<string, string> = {
  ...FEATURE_LABELS,
  ...Object.fromEntries(Object.keys(LEGACY_FEATURE_ALIASES).map((k) => [k, featureLabel(k)])),
};

/** Plan display names, legacy codes included. */
export const TIER_DISPLAY_NAMES: Record<string, string> = {
  web_starter: planName('web_starter'),
  starter: planName('web_starter'),
  plus: planName('plus'),
  complete: planName('complete'),
  family_plus: planName('complete'),
};

type ServerFeatures = Record<string, FeatureValue>;
const EMPTY_FEATURES: ServerFeatures = {};

/**
 * Normalise the /subscriptions/features map. Values are plain (bool/number/
 * string); an older server sent `{has_access, limit}` objects per feature.
 */
export function normaliseFeatureMap(raw: unknown): ServerFeatures {
  const out: ServerFeatures = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value && typeof value === 'object') {
      const v = value as { has_access?: unknown; limit?: unknown };
      if (typeof v.limit === 'number' || typeof v.limit === 'string') out[key] = v.limit;
      else out[key] = Boolean(v.has_access);
    } else if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
      out[key] = value;
    }
  }
  return out;
}

/** Look up a feature in a server map (legacy keys resolved), else in the matrix for `tier`. */
export function resolveFeatureValue(
  features: ServerFeatures,
  tier: string,
  feature: string,
): FeatureValue {
  const key = canonicalFeature(feature);
  if (features[key] !== undefined) return features[key];
  if (features[feature] !== undefined) return features[feature];
  return limit(tier, key);
}

interface SubscriptionContextValue {
  // Current subscription state
  tier: string;
  tierDisplayName: string;
  status: string;
  features: Record<string, FeatureValue>;
  isLoading: boolean;

  // Subscription details
  subscription: SubscriptionStatus | null;

  // Feature access checks
  hasFeature: (feature: string) => boolean;
  getLimit: (feature: string) => number;
  getValue: (feature: string) => FeatureValue;
  getRequiredTier: (feature: string) => 'plus' | 'complete' | null;

  // Tier checks
  isPaid: () => boolean;
  isFree: () => boolean;
  isPlus: () => boolean;
  isComplete: () => boolean;

  // Actions
  refresh: () => Promise<void>;
}

const SubscriptionContext = createContext<SubscriptionContextValue | undefined>(undefined);

export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [loadedSubscription, setSubscription] = useState<SubscriptionStatus | null>(null);
  const [loadedFeatures, setFeatures] = useState<ServerFeatures>({});
  const [loadedTier, setServerTier] = useState<string | null>(null);
  const [loading, setIsLoading] = useState(true);

  // Signed out: nothing loaded applies (derived, so no state reset is needed).
  const subscription = isAuthenticated ? loadedSubscription : null;
  const features = isAuthenticated ? loadedFeatures : EMPTY_FEATURES;
  const serverTier = isAuthenticated ? loadedTier : null;
  const isLoading = isAuthenticated && loading;

  // Computed values
  const tier = canonicalPlan(serverTier || subscription?.tier);
  const tierDisplayName = planName(tier);
  const status = subscription?.status || 'active';

  /** Value of a feature for this user: the server's map, else the plan matrix. */
  const getValue = useCallback(
    (feature: string): FeatureValue => resolveFeatureValue(features, tier, feature),
    [features, tier],
  );

  /** Whether the user's plan includes a feature. Unknown features are off. */
  const hasFeature = useCallback((feature: string): boolean => valueAllows(getValue(feature)), [getValue]);

  /** Numeric limit for a feature (e.g. circle_contacts_limit); 0 if not numeric. */
  const getLimit = useCallback((feature: string): number => {
    const value = getValue(feature);
    return typeof value === 'number' ? value : 0;
  }, [getValue]);

  /** The paid plan that unlocks a feature, or null if it is free or unknown. */
  const getRequiredTier = useCallback((feature: string): 'plus' | 'complete' | null => {
    const req = requiredPlan(feature);
    return req === 'plus' || req === 'complete' ? req : null;
  }, []);

  /**
   * Check if user is on a paid tier
   */
  const isPaid = useCallback((): boolean => {
    return planRank(tier) >= 1;
  }, [tier]);

  /**
   * Check if user is on free tier
   */
  const isFree = useCallback((): boolean => {
    return planRank(tier) === 0;
  }, [tier]);

  /**
   * Check if user is on Plus tier or higher
   */
  const isPlus = useCallback((): boolean => {
    return planRank(tier) >= 1;
  }, [tier]);

  /**
   * Check if user is on Complete tier
   */
  const isComplete = useCallback((): boolean => {
    return planRank(tier) >= 2;
  }, [tier]);

  /**
   * Refresh subscription data from API
   */
  const refresh = useCallback(async () => {
    if (!isAuthenticated) return;

    try {
      const [subData, featuresData] = await Promise.all([
        subscriptionAPI.getCurrentSubscription(),
        subscriptionAPI.getFeatures(),
      ]);

      setSubscription(subData);
      setFeatures(normaliseFeatureMap(featuresData?.features));
      setServerTier(featuresData?.tier ?? null);
    } catch (error) {
      console.error('Failed to load subscription data:', error);
      // Don't clear existing data on error - keep stale data
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  // Load subscription data when authenticated
  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; refresh only sets state after its first await
    void refresh();
  }, [isAuthenticated, authLoading, refresh]);

  // Refresh on window focus (user may have upgraded in another tab)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isAuthenticated && !isLoading) {
        refresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isAuthenticated, isLoading, refresh]);

  const value: SubscriptionContextValue = {
    tier,
    tierDisplayName,
    status,
    features,
    isLoading: isLoading || authLoading,
    subscription,
    hasFeature,
    getLimit,
    getValue,
    getRequiredTier,
    isPaid,
    isFree,
    isPlus,
    isComplete,
    refresh,
  };

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
    </SubscriptionContext.Provider>
  );
}

/**
 * Hook to access subscription context
 */
export function useSubscription(): SubscriptionContextValue {
  const context = useContext(SubscriptionContext);
  if (context === undefined) {
    throw new Error('useSubscription must be used within a SubscriptionProvider');
  }
  return context;
}
