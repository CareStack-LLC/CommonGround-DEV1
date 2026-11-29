'use client';

import { TrendingUp } from 'lucide-react';

interface ARIAPatternForecastProps {
    forecast: string;
}

/**
 * ARIA V3 Beta: Pattern Forecast
 *
 * Displays predictive analysis based on session memory patterns.
 * Intended for the professional dashboard Sentinel Shield tab.
 * Gated by ARIA_V3_FORECAST flag.
 *
 * Portal-aware styling using semantic CSS variables.
 */
export function ARIAPatternForecast({ forecast }: ARIAPatternForecastProps) {
    if (!forecast) return null;

    return (
        <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-cg-pattern-subtle border border-cg-pattern/20">
            <TrendingUp className="h-5 w-5 text-cg-amber-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                    <p className="text-sm font-semibold text-cg-amber-dark">
                        Pattern forecast
                    </p>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-sm font-semibold bg-[var(--portal-accent)]/10 text-[var(--portal-accent)] border border-[var(--portal-accent)]/20">
                        Beta
                    </span>
                </div>
                <p className="text-sm text-foreground leading-relaxed">
                    {forecast}
                </p>
            </div>
        </div>
    );
}
