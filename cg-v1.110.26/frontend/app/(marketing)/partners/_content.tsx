'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import {
    Users,
    Heart,
    ArrowRight,
    MapPin,
    Globe,
    Mail,
    Loader2,
    TrendingDown,
    ShieldAlert
} from 'lucide-react';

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

function PartnerCard({ slug, name, description, website, contact, location, logoUrl }: {
    slug: string;
    name: string;
    description: string;
    website: string;
    contact: string;
    location: string;
    logoUrl: string;
}) {
    const [metrics, setMetrics] = useState<PartnerMetrics | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        async function fetchMetrics() {
            try {
                const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/v1/partners/${slug}/impact-metrics`);
                if (res.ok) {
                    const data = await res.json();
                    setMetrics(data.metrics);
                }
            } catch (error) {
                console.error('Failed to fetch metrics', error);
            } finally {
                setLoading(false);
            }
        }
        fetchMetrics();
    }, [slug]);

    return (
        <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 hover:shadow-xl transition-all duration-300 group">
            <div className="flex flex-col md:flex-row gap-8 items-start">
                {/* Logo / Image Section */}
                <div className="w-full md:w-1/3 shrink-0">
                    <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-gray-100 mb-6">
                        {/* Using a placeholder or the passed logo URL. */}
                        <img
                            src={logoUrl}
                            alt={`${name} cover`}
                            className="object-cover w-full h-full transform group-hover:scale-105 transition-transform duration-700"
                            onError={(e) => {
                                e.currentTarget.style.display = 'none';
                                // Show fallback gradient if image fails
                                e.currentTarget.parentElement!.style.background = 'linear-gradient(to bottom right, #e2e8f0, #cbd5e1)';
                            }}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent"></div>
                        <div className="absolute bottom-4 left-4 text-white font-serif font-bold text-xl">
                            {name}
                        </div>
                    </div>

                    <div className="space-y-4 text-sm text-gray-600">
                        <div className="flex items-center gap-3">
                            <MapPin className="w-4 h-4 text-cg-sage" />
                            <span>{location}</span>
                        </div>
                        <div className="flex items-center gap-3">
                            <Globe className="w-4 h-4 text-cg-sage" />
                            <a href={`https://${website}`} target="_blank" rel="noopener noreferrer" className="hover:text-cg-sage hover:underline decoration-1 underline-offset-4 transition-colors">
                                {website}
                            </a>
                        </div>
                        <div className="flex items-center gap-3">
                            <Mail className="w-4 h-4 text-cg-sage" />
                            <a href={`mailto:${contact}`} className="hover:text-cg-sage hover:underline decoration-1 underline-offset-4 transition-colors">
                                {contact}
                            </a>
                        </div>
                    </div>
                </div>

                {/* Content Section */}
                <div className="flex-1">
                    <div className="mb-8">
                        <h3 className="text-3xl font-serif font-bold text-foreground mb-3" style={{ fontFamily: 'var(--font-serif)' }}>
                            Mission and impact
                        </h3>
                        <p className="text-lg text-gray-600 leading-relaxed font-light">
                            {description}
                        </p>
                    </div>

                    {/* Live Metrics Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {/* Metric 1: Families Served */}
                        <div className="bg-cg-sand p-6 rounded-2xl border border-cg-sage/10">
                            <div className="flex items-center gap-2 mb-2 text-cg-amber">
                                <Users className="w-5 h-5" />
                                <span className="text-xs font-bold uppercase tracking-wider">Parents active</span>
                            </div>
                            <div className="text-3xl font-serif font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                                {loading ? <Loader2 className="w-6 h-6 animate-spin text-gray-300" /> : (metrics?.active_users || metrics?.codes_activated || 0)}
                            </div>
                            <div className="text-xs text-gray-500 mt-1">Using CommonGround through this partner</div>
                        </div>

                        {/* Metric 2: Conflict Reduction */}
                        <div className="bg-cg-sand p-6 rounded-2xl border border-cg-sage/10">
                            <div className="flex items-center gap-2 mb-2 text-cg-amber">
                                <TrendingDown className="w-5 h-5" />
                                <span className="text-xs font-bold uppercase tracking-wider">Messages with no flag</span>
                            </div>
                            <div className="text-3xl font-serif font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                                {loading ? <Loader2 className="w-6 h-6 animate-spin text-gray-300" /> : (metrics?.conflict_reduction_pct ? `${metrics.conflict_reduction_pct}%` : 'Not enough data yet')}
                            </div>
                            <div className="text-xs text-gray-500 mt-1">Share of messages ARIA didn&apos;t need to flag</div>
                        </div>

                        {/* Metric 3: Messages Improved (ARIA Interventions) */}
                        <div className="bg-cg-sand p-6 rounded-2xl border border-cg-sage/10">
                            <div className="flex items-center gap-2 mb-2 text-cg-amber">
                                <ShieldAlert className="w-5 h-5" />
                                <span className="text-xs font-bold uppercase tracking-wider">ARIA suggestions</span>
                            </div>
                            <div className="text-3xl font-serif font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                                {loading ? <Loader2 className="w-6 h-6 animate-spin text-gray-300" /> : (metrics?.aria_interventions || 0)}
                            </div>
                            <div className="text-xs text-gray-500 mt-1">Times ARIA offered calmer wording</div>
                        </div>
                    </div>

                    <div className="mt-8 flex justify-end">
                        <Link href={`/${slug}`} className="inline-flex items-center font-medium text-cg-sage hover:text-cg-amber transition-colors group/link">
                            See {name}&apos;s page <ArrowRight className="w-4 h-4 ml-1 transform group-hover/link:translate-x-1 transition-transform" />
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
}

export function PartnersDirectoryContent() {
    return (
        <div className="font-sans text-foreground bg-cg-sand min-h-screen">
            {/* Hero Section */}
            <section className="relative pt-24 pb-16 px-6 overflow-hidden">
                <div className="absolute inset-0 opacity-10 pointer-events-none">
                    <div className="absolute top-0 left-1/4 w-96 h-96 bg-cg-sage rounded-full blur-3xl"></div>
                    <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-cg-amber rounded-full blur-3xl"></div>
                </div>

                <div className="relative max-w-4xl mx-auto text-center z-10">
                    <h1 className="text-5xl sm:text-6xl lg:text-7xl font-serif text-foreground mb-6 leading-[1.05]" style={{ fontFamily: 'var(--font-serif)' }}>
                        Support that keeps going after families leave your office
                    </h1>
                    <p className="text-xl sm:text-2xl text-gray-600 mb-8 leading-relaxed max-w-2xl mx-auto">
                        These organizations give the parents they serve free access to CommonGround. The numbers below are live and anonymized.
                    </p>
                    <div className="flex flex-col items-center gap-3">
                        <Link
                            href="/grant-partnership"
                            className="inline-flex h-12 items-center justify-center rounded-full bg-cg-sage px-8 text-sm font-medium text-white shadow transition-all hover:bg-cg-sage/90 hover:shadow-lg hover:-translate-y-0.5"
                        >
                            Apply for a grant partnership
                        </Link>
                        <p className="text-sm text-gray-500">Free for your organization &middot; 25 family accounts &middot; 6 months each</p>
                    </div>
                </div>
            </section>

            {/* Directory Grid */}
            <section className="px-6 pb-24">
                <div className="max-w-6xl mx-auto space-y-12">
                    {/* Forever Forward Card */}
                    <PartnerCard
                        slug="foreverforward"
                        name="Forever Forward"
                        description="Forever Forward helps fathers become the parents they want to be. Through education, mentorship and community support, they help dads handle co-parenting and build lasting relationships with their children."
                        website="4everforward.net"
                        contact="info@4everforward.net"
                        location="Los Angeles, CA"
                        logoUrl="/assets/marketing/forever-forward-hero.png"
                    />

                    {/* Call to Action for new partners */}
                    <div className="mt-16 text-center">
                        <h2 className="text-2xl text-foreground mb-3" style={{ fontFamily: 'var(--font-serif)' }}>Run a program for separated parents?</h2>
                        <p className="text-gray-600 mb-6">Give the families you serve free access to CommonGround, plus a dashboard that shows how they&apos;re using it.</p>
                        <Link
                            href="/grant-partnership"
                            className="inline-flex h-12 items-center justify-center rounded-full bg-cg-sage px-8 text-sm font-medium text-white shadow transition-all hover:bg-cg-sage/90 hover:shadow-lg hover:-translate-y-0.5"
                        >
                            Apply for a grant partnership
                        </Link>
                        <p className="mt-3 text-sm text-gray-500">Free for your organization &middot; 25 family accounts &middot; 6 months each</p>
                    </div>
                </div>
            </section>
        </div>
    );
}
