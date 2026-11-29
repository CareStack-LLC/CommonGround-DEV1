'use client';

import { useState, useEffect } from 'react';
import { getAccessToken } from '@/lib/api';
import { useParams } from 'next/navigation';
// import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
// import { Button } from '@/components/ui/button';
import {
    Loader2,
    AlertCircle
} from 'lucide-react';

import ImpactBoard from './components/ImpactBoard';

interface PartnerMetrics {
    codes_distributed: number;
    codes_activated: number;
    activation_rate: number;
    active_users: number;
    messages_sent: number;
    aria_interventions: number;
    schedules_created: number;
    conflict_reduction_pct: number | null;
}

interface AnonymousUser {
    anonymous_user_id: string;
    activated_at: string;
    last_active: string | null;
    message_count: number;
    is_active: boolean;
}

interface GrantCodeStatus {
    code: string;
    is_activated: boolean;
    distributed_date: string | null;
    activated_date: string | null;
    anonymous_user_id: string | null;
}

interface DashboardData {
    partner: {
        partner_slug: string;
        display_name: string;
        codes_remaining: number;
    };
    metrics: PartnerMetrics;
    active_users: AnonymousUser[];
    grant_codes: GrantCodeStatus[];
    period_start: string;
    period_end: string;
}

export default function PartnerDashboardPage() {
    const params = useParams();
    const partnerSlug = params.slug as string;

    const [data, setData] = useState<DashboardData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [isStaff, setIsStaff] = useState(false);

    async function fetchDashboard() {
        // loading starts true and error starts null; this runs once per partner.
        try {
            const token = getAccessToken();

            // 1. Try fetching protected dashboard data
            let res = await fetch(
                `${process.env.NEXT_PUBLIC_API_URL}/api/v1/partners/${partnerSlug}/dashboard`,
                {
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    }
                }
            );

            if (res.ok) {
                const dashboardData = await res.json();
                setData(dashboardData);
                setIsStaff(true);
                setLoading(false);
                return;
            }

            // 2. Fallback to public impact metrics if unauthorized or not logged in
            res = await fetch(
                `${process.env.NEXT_PUBLIC_API_URL}/api/v1/partners/${partnerSlug}/impact-metrics`,
                {
                    headers: {
                        'Content-Type': 'application/json'
                    }
                }
            );

            if (!res.ok) {
                if (res.status === 404) {
                    setError("We couldn't find this partner");
                } else {
                    setError("We couldn't load this partner's impact data");
                }
                return;
            }

            const publicData = await res.json();
            setData(publicData);
            setIsStaff(false);
        } catch {
            setError("We couldn't reach CommonGround");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        // Deferred so no state is set synchronously inside the effect body.
        void Promise.resolve().then(fetchDashboard);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchDashboard only reads partnerSlug
    }, [partnerSlug]);

    if (loading) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center bg-background" role="status">
                <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
                <p className="mt-3 text-muted-foreground">Loading partner impact data…</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center bg-background p-6 text-center" role="alert">
                <AlertCircle className="h-12 w-12 text-cg-error mb-4" aria-hidden="true" />
                <h1 className="text-xl font-semibold text-foreground mb-2">{error}</h1>
                <p className="text-muted-foreground max-w-sm">
                    Check the link you were given, or try again in a few minutes.
                </p>
            </div>
        );
    }

    if (!data) return null;

    const { partner, metrics } = data;

    return <ImpactBoard partner={partner} metrics={metrics} isStaff={isStaff} />;
}
