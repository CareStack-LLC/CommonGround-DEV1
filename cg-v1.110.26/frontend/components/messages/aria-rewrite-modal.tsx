'use client';

import { useState } from 'react';
import { Shield, ShieldAlert, ShieldX, RotateCcw, Send, Edit3, AlertTriangle, Sparkles, Scale, Flame, Moon, Zap, Waves, TrendingUp, Lightbulb, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { planName } from '@/lib/plans';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

export interface ARIARewritePayload {
    aria_flagged: true;
    aria_mode: 'standard' | 'strict';
    original_message: string;
    suggested_rewrite: string | null;
    /** Signed by the server; send back with the unedited rewrite (required in strict mode). */
    rewrite_token?: string | null;
    /** Signed by the server; send back with the resend so the outcome is recorded. */
    intervention_token?: string | null;
    explanation: string;
    categories: string[];
    toxicity_score?: number;
    severity?: string;
    confidence_score?: number;
    response_time_ms?: number;
    // V2 Sentinel Shield enrichment
    v2_category_confidence?: Record<string, number>;
    v2_window_heat?: number;
    v2_domain_scores?: Record<string, number>;
    v2_session_patterns?: string[];
    v2_time_signals?: string[];
    v2_recipient_coaching?: string;
    v2_reporting_tags?: string[];
    v2_legal_flags?: string[];
    /**
     * False on plans without ARIA suggested rewrites (Web Starter): the
     * message was flagged, no rewrite was generated, and the parent edits it.
     */
    rewrite_available?: boolean;
    /**
     * False when the original can't be sent as written (strict mode, or a
     * threat-level message ARIA held for rewording). The server refuses it.
     */
    can_send_anyway?: boolean;
    /** Set with rewrite_available=false: the plan that adds rewrites. */
    upgrade?: { code: string; feature: string; required_plan: string } | null;
}

interface ARIARewriteModalProps {
    payload: ARIARewritePayload;
    onUseRewrite: (rewrittenContent: string) => void;
    onEditRewrite: (startingContent: string) => void;
    /** Only shown in Standard mode */
    onSendOriginal?: () => void;
    onCancel: () => void;
    isSending?: boolean;
    /** Context determines header text and styling */
    context?: 'parent' | 'child' | 'circle_contact';
}

/** Time signal display config (lucide icons, not emoji) */
const TIME_SIGNAL_CONFIG: Record<string, { label: string; icon: LucideIcon }> = {
    late_night: { label: 'Late night', icon: Moon },
    message_storm: { label: 'Rapid messages', icon: Zap },
    silence_to_flood: { label: 'Silence then many messages', icon: Waves },
    sustained_campaign: { label: 'Sustained pattern', icon: TrendingUp },
};

/** V2 Domain display config — severity-tiered dot colours (decoration; the label carries meaning) */
const DOMAIN_CONFIG: Record<string, { label: string; color: string }> = {
    CTRL: { label: 'Coercive control', color: 'bg-cg-error' },
    THRT: { label: 'Threats', color: 'bg-cg-error' },
    PSYB: { label: 'Psychological', color: 'bg-cg-amber' },
    CONT: { label: 'Contempt', color: 'bg-cg-amber' },
    ALNT: { label: 'Alienation', color: 'bg-cg-amber' },
    ESCP: { label: 'Escalation', color: 'bg-cg-amber' },
    PAGG: { label: 'Passive aggression', color: 'bg-[var(--portal-accent)]' },
    MNIP: { label: 'Manipulation', color: 'bg-[var(--portal-accent)]' },
};

/** Severity tier colour classes — AA text shades only */
const SEVERITY_COLORS = {
    severe: 'bg-cg-error-subtle text-cg-error-dark border-cg-error/20',
    moderate: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber/20',
    mild: 'bg-muted text-foreground border-border',
} as const;

/** Category display config — V1 labels + V2 Sentinel Shield categories */
const CATEGORY_CONFIG: Record<string, { label: string; color: string }> = {
    // Severe — confirmed harmful patterns
    hate_speech: { label: 'Hate speech', color: SEVERITY_COLORS.severe },
    sexual_harassment: { label: 'Sexual harassment', color: SEVERITY_COLORS.severe },
    threats: { label: 'Threats', color: SEVERITY_COLORS.severe },
    threatening: { label: 'Threats', color: SEVERITY_COLORS.severe },
    grooming: { label: 'Grooming', color: SEVERITY_COLORS.severe },
    stranger_danger: { label: 'Stranger danger', color: SEVERITY_COLORS.severe },
    // Moderate — escalation risk
    custody_weaponization: { label: 'Using custody as leverage', color: SEVERITY_COLORS.moderate },
    parental_alienation: { label: 'Parental alienation', color: SEVERITY_COLORS.moderate },
    manipulation: { label: 'Manipulation', color: SEVERITY_COLORS.moderate },
    emotional_manipulation: { label: 'Emotional manipulation', color: SEVERITY_COLORS.moderate },
    coparenting_conflict: { label: 'Parenting conflict', color: SEVERITY_COLORS.moderate },
    hostility: { label: 'Hostility', color: SEVERITY_COLORS.moderate },
    financial_coercion: { label: 'Financial pressure', color: SEVERITY_COLORS.moderate },
    bullying: { label: 'Bullying', color: SEVERITY_COLORS.moderate },
    controlling: { label: 'Controlling', color: SEVERITY_COLORS.moderate },
    insult: { label: 'Insult', color: SEVERITY_COLORS.moderate },
    blame: { label: 'Blame', color: SEVERITY_COLORS.moderate },
    age_inappropriate: { label: 'Not right for a child', color: SEVERITY_COLORS.moderate },
    // Mild — tone concerns
    profanity: { label: 'Profanity', color: SEVERITY_COLORS.mild },
    sarcasm: { label: 'Sarcasm', color: SEVERITY_COLORS.mild },
    dismissive: { label: 'Dismissive', color: SEVERITY_COLORS.mild },
    passive_aggressive: { label: 'Passive aggressive', color: SEVERITY_COLORS.mild },
    modern_slang: { label: 'Inappropriate slang', color: SEVERITY_COLORS.mild },
    evasion: { label: 'Evasion attempt', color: SEVERITY_COLORS.mild },
};

/** Severity tier config. Titles follow the playbook: ARIA suggests; the parent decides. */
function getSeverityConfig(severity: string | undefined, isStrict: boolean) {
    switch (severity) {
        case 'severe':
            return {
                accent: 'bg-cg-error',
                icon: ShieldX,
                title: isStrict ? "This message can't be sent as written" : 'ARIA strongly suggests rewriting this',
                iconColor: 'text-cg-error',
            };
        case 'moderate':
            return {
                accent: 'bg-cg-amber',
                icon: ShieldAlert,
                title: 'ARIA suggests a calmer way to say this',
                iconColor: 'text-cg-amber-dark',
            };
        default: // mild or safe
            return {
                accent: 'bg-cg-amber',
                icon: Shield,
                title: 'Tone check',
                iconColor: 'text-cg-amber-dark',
            };
    }
}

const sectionLabel = 'text-sm font-semibold text-muted-foreground';

/**
 * ARIA v2 rewrite dialog (Radix).
 *
 * Shown when the backend returns a 202 with aria_flagged=true. Presents the
 * original message next to ARIA's rewrite. Focus is trapped while it is open,
 * Escape and the close button cancel (unless a send is in flight), and focus
 * returns to the compose box afterwards.
 *
 * Modes:
 * - Standard: Accept / Edit / Send original (adults)
 * - Strict: Accept / Edit only (children, or strict-mode parents)
 *
 * Contexts:
 * - parent / circle_contact: plain adult language
 * - child: KidSpace language
 */
export function ARIARewriteModal({
    payload,
    onUseRewrite,
    onSendOriginal,
    onCancel,
    isSending = false,
    context = 'parent',
}: ARIARewriteModalProps) {
    const [editingRewrite, setEditingRewrite] = useState(false);
    // Web Starter: flagged, but no AI rewrite on this plan.
    const rewritesOffPlan = payload.rewrite_available === false;
    const upgradePlanName = planName(payload.upgrade?.required_plan ?? 'plus');
    const [editedContent, setEditedContent] = useState(payload.suggested_rewrite ?? '');
    const isStrict = payload.aria_mode === 'strict';
    const isChild = context === 'child';
    const severity = payload.severity || (payload.toxicity_score && payload.toxicity_score >= 0.8 ? 'severe' : payload.toxicity_score && payload.toxicity_score >= 0.6 ? 'moderate' : 'mild');
    const config = getSeverityConfig(severity, isStrict);
    const IconComponent = config.icon;

    const handleUseRewrite = () => {
        onUseRewrite(editingRewrite ? editedContent : (payload.suggested_rewrite ?? ''));
    };

    const handleStartEdit = () => {
        setEditedContent(payload.suggested_rewrite ?? payload.original_message);
        setEditingRewrite(true);
    };

    const handleConfirmEdit = () => {
        onUseRewrite(editedContent);
    };

    const handleOpenChange = (open: boolean) => {
        if (!open && !isSending) onCancel();
    };

    // Child-friendly content (KidSpace voice)
    if (isChild) {
        return (
            <Dialog open onOpenChange={handleOpenChange}>
                <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-lg">
                            <Sparkles className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                            ARIA wants to help!
                        </DialogTitle>
                        <DialogDescription className="text-base">
                            Your message might not sound the way you mean it. Here&apos;s a kinder way to say it.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                            <p className={sectionLabel}>What you wrote</p>
                            <div className="rounded-xl bg-cg-amber-subtle border border-border p-3 min-h-[80px]">
                                <p className="text-base text-foreground leading-relaxed">{payload.original_message}</p>
                            </div>
                        </div>
                        <div className="space-y-1.5">
                            {editingRewrite ? (
                                <>
                                    <label htmlFor="aria-child-rewrite" className={`${sectionLabel} flex items-center gap-1`}>
                                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                        Your new message
                                    </label>
                                    <textarea
                                        id="aria-child-rewrite"
                                        value={editedContent}
                                        onChange={(e) => setEditedContent(e.target.value)}
                                        className="w-full rounded-xl bg-cg-sage-subtle border border-cg-sage p-3 text-base text-foreground leading-relaxed resize-none min-h-[80px] focus:outline-none focus:ring-2 focus:ring-cg-sage"
                                        autoFocus
                                    />
                                </>
                            ) : (
                                <>
                                    <p className={`${sectionLabel} flex items-center gap-1`}>
                                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                        ARIA&apos;s version
                                    </p>
                                    <div className="rounded-xl bg-cg-sage-subtle border border-border p-3 min-h-[80px]">
                                        {payload.suggested_rewrite ? (
                                            <p className="text-base text-foreground leading-relaxed">{payload.suggested_rewrite}</p>
                                        ) : (
                                            <p className="text-base text-muted-foreground italic">
                                                Try writing your message a different way!
                                            </p>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>

                    {/* V2: Child-friendly heat indicator (only when heat is noticeable) */}
                    {payload.v2_window_heat != null && payload.v2_window_heat > 2 && (
                        <div className="flex items-start gap-2.5 px-4 py-3 rounded-2xl bg-cg-amber-subtle border border-border">
                            <Sparkles className="h-5 w-5 text-cg-amber-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
                            <p className="text-base text-foreground leading-relaxed">
                                This conversation is getting a little warm. Let&apos;s take a deep breath!
                            </p>
                        </div>
                    )}

                    {/* V2: Child-friendly coaching tip */}
                    {payload.v2_recipient_coaching && (
                        <div className="flex items-start gap-2.5 px-4 py-3 rounded-2xl bg-cg-sage-subtle border border-border">
                            <Lightbulb className="h-5 w-5 text-cg-sage-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
                            <p className="text-base text-foreground leading-relaxed">
                                ARIA&apos;s tip: {payload.v2_recipient_coaching}
                            </p>
                        </div>
                    )}

                    {/* Big, friendly action buttons */}
                    <div className="flex flex-col sm:flex-row gap-3">
                        {!editingRewrite && payload.suggested_rewrite && (
                            <Button size="lg" onClick={handleUseRewrite} disabled={isSending} className="flex-1">
                                <Sparkles className="h-4 w-4" aria-hidden="true" />
                                Send ARIA&apos;s version
                            </Button>
                        )}
                        {!editingRewrite ? (
                            <Button size="lg" variant="outline" onClick={handleStartEdit} disabled={isSending}>
                                <Edit3 className="h-4 w-4" aria-hidden="true" />
                                Change my message
                            </Button>
                        ) : (
                            <Button size="lg" onClick={handleConfirmEdit} disabled={isSending || !editedContent.trim()} className="flex-1">
                                <Send className="h-4 w-4" aria-hidden="true" />
                                Send my new message
                            </Button>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        );
    }

    const severityPct = Math.round(Math.min((payload.toxicity_score ?? payload.confidence_score ?? 0) * 100, 100));

    // Adult version (parent + circle_contact)
    return (
        <Dialog open onOpenChange={handleOpenChange}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-0 gap-0">
                {/* Severity accent bar (decoration; the title says the same thing in words) */}
                <div aria-hidden="true" className={`h-1 ${config.accent}`} />

                <DialogHeader className="px-5 pt-5 pb-4 border-b border-border pr-12">
                    <DialogTitle className="flex flex-wrap items-center gap-2 text-base leading-snug">
                        <IconComponent className={`h-5 w-5 flex-shrink-0 ${config.iconColor}`} aria-hidden="true" />
                        {config.title}
                        {isStrict && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-sm font-semibold bg-muted text-foreground border border-border">
                                Strict mode
                            </span>
                        )}
                    </DialogTitle>
                    <DialogDescription className="text-sm leading-relaxed">
                        {payload.explanation}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-3 px-5 pt-4">
                    {/* Category badges with optional confidence */}
                    {payload.categories && payload.categories.length > 0 && (
                        <ul className="flex flex-wrap gap-1.5" aria-label="What ARIA noticed">
                            {payload.categories.map((cat) => {
                                const catConfig = CATEGORY_CONFIG[cat] || {
                                    label: cat.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase()),
                                    color: SEVERITY_COLORS.mild,
                                };
                                const confidence = payload.v2_category_confidence?.[cat];
                                return (
                                    <li
                                        key={cat}
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-sm font-semibold border ${catConfig.color}`}
                                    >
                                        {catConfig.label}
                                        {confidence != null && confidence > 0.5 && (
                                            <span className="tabular-nums font-normal">{Math.round(confidence * 100)}%</span>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}

                    {/* Confidence/severity meter */}
                    {(payload.toxicity_score !== undefined || payload.confidence_score !== undefined) && (
                        <div className="flex items-center gap-2">
                            <span className={sectionLabel}>Severity</span>
                            <div
                                className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden"
                                role="progressbar"
                                aria-valuenow={severityPct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label={`Severity ${severityPct}%`}
                            >
                                <div
                                    className={`h-full rounded-full transition-all duration-700 ease-out ${config.accent}`}
                                    style={{ width: `${severityPct}%` }}
                                />
                            </div>
                            <span className="text-sm font-semibold tabular-nums text-muted-foreground">{severityPct}%</span>
                        </div>
                    )}

                    {/* V2: Window Heat Indicator */}
                    {payload.v2_window_heat != null && payload.v2_window_heat > 0 && (
                        <div className="flex items-center gap-2">
                            <Flame className="h-3.5 w-3.5 text-cg-amber-dark flex-shrink-0" aria-hidden="true" />
                            <span className={sectionLabel}>Conversation heat</span>
                            <div
                                className="flex-1 h-1.5 bg-[var(--portal-border)] rounded-full overflow-hidden"
                                role="progressbar"
                                aria-valuenow={payload.v2_window_heat}
                                aria-valuemin={0}
                                aria-valuemax={5}
                                aria-label={`Conversation heat: ${payload.v2_window_heat.toFixed(1)} out of 5`}
                            >
                                <div
                                    className={`h-full rounded-full transition-all duration-700 ease-out ${payload.v2_window_heat >= 3.5 ? 'bg-cg-heat-high' : 'bg-cg-heat'}`}
                                    style={{ width: `${Math.min((payload.v2_window_heat / 5) * 100, 100)}%` }}
                                />
                            </div>
                            <span className="text-sm font-semibold tabular-nums text-muted-foreground">
                                {payload.v2_window_heat.toFixed(1)}/5
                            </span>
                        </div>
                    )}

                    {/* V2: Domain Scores */}
                    {payload.v2_domain_scores && Object.keys(payload.v2_domain_scores).length > 0 && (
                        <ul className="flex flex-wrap gap-1.5" aria-label="Patterns ARIA scored">
                            {Object.entries(payload.v2_domain_scores)
                                .filter(([, score]) => score > 0)
                                .sort(([, a], [, b]) => b - a)
                                .map(([domain, score]) => {
                                    const domainCfg = DOMAIN_CONFIG[domain];
                                    if (!domainCfg) return null;
                                    return (
                                        <li
                                            key={domain}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-sm font-semibold bg-[var(--portal-surface)] text-foreground border border-[var(--portal-border)]"
                                        >
                                            <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${domainCfg.color}`} />
                                            {domainCfg.label}
                                            <span className="text-muted-foreground ml-0.5">{Math.round(score * 100)}%</span>
                                        </li>
                                    );
                                })}
                        </ul>
                    )}

                    {/* V2: Time Signal Badges */}
                    {payload.v2_time_signals && payload.v2_time_signals.length > 0 && (
                        <ul className="flex flex-wrap gap-1.5" aria-label="Timing patterns">
                            {payload.v2_time_signals.map((signal) => {
                                const signalCfg = TIME_SIGNAL_CONFIG[signal];
                                const SignalIcon = signalCfg?.icon ?? Zap;
                                return (
                                    <li
                                        key={signal}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-sm font-semibold bg-cg-time-signal-subtle text-cg-slate-dark border border-cg-time-signal/20"
                                    >
                                        <SignalIcon className="h-3.5 w-3.5" aria-hidden="true" />
                                        {signalCfg?.label ?? signal.replace(/_/g, ' ')}
                                    </li>
                                );
                            })}
                        </ul>
                    )}

                    {/* V2: Session Patterns */}
                    {payload.v2_session_patterns && payload.v2_session_patterns.length > 0 && (
                        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-cg-pattern-subtle border border-cg-pattern/20">
                            <TrendingUp className="h-4 w-4 text-cg-amber-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
                            <div>
                                <p className="text-sm font-semibold text-cg-amber-dark mb-1">Recurring patterns</p>
                                <p className="text-sm text-foreground leading-relaxed">
                                    {payload.v2_session_patterns.join(' · ')}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* V2: Recipient Coaching Note */}
                    {payload.v2_recipient_coaching && (
                        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-cg-coaching-subtle border border-cg-coaching/20">
                            <Lightbulb className="h-4 w-4 text-cg-coaching flex-shrink-0 mt-0.5" aria-hidden="true" />
                            <div>
                                <p className="text-sm font-semibold text-cg-coaching mb-1">ARIA coaching tip</p>
                                <p className="text-sm text-foreground leading-relaxed">
                                    {payload.v2_recipient_coaching}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* V2: Legal Flags (if present) */}
                    {payload.v2_legal_flags && payload.v2_legal_flags.length > 0 && (
                        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-cg-legal-subtle border border-cg-legal/20">
                            <Scale className="h-4 w-4 text-cg-error-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
                            <div>
                                <p className="text-sm font-semibold text-cg-error-dark mb-1">Legal concern</p>
                                <p className="text-sm text-foreground leading-relaxed">
                                    {payload.v2_legal_flags.map(f => f.replace(/_/g, ' ')).join(', ')}
                                </p>
                            </div>
                        </div>
                    )}
                </div>

                {/* Side-by-side comparison */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-5">
                    {/* Original */}
                    <div className="space-y-1.5">
                        <p className={sectionLabel}>Your message</p>
                        <div className="rounded-xl bg-muted border border-border p-3 min-h-[80px]">
                            <p className="text-sm text-foreground leading-relaxed">{payload.original_message}</p>
                        </div>
                    </div>

                    {/* ARIA Suggestion */}
                    <div className="space-y-1.5">
                        {editingRewrite ? (
                            <>
                                <label htmlFor="aria-rewrite-edit" className="text-sm font-semibold text-cg-sage-dark flex items-center gap-1">
                                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Your edited message
                                </label>
                                <textarea
                                    id="aria-rewrite-edit"
                                    value={editedContent}
                                    onChange={(e) => setEditedContent(e.target.value)}
                                    className="w-full rounded-xl bg-cg-sage-subtle border border-cg-sage p-3 text-sm text-foreground leading-relaxed resize-none min-h-[80px] focus:outline-none focus:ring-2 focus:ring-cg-sage"
                                    autoFocus
                                />
                            </>
                        ) : rewritesOffPlan ? (
                            <>
                                <p className="text-sm font-semibold text-cg-sage-dark flex items-center gap-1">
                                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Edit your message
                                </p>
                                <div className="rounded-xl bg-cg-sage-subtle border border-border p-3 min-h-[80px] space-y-2">
                                    <p className="text-sm text-foreground leading-relaxed">
                                        Change the parts ARIA flagged, then send it. ARIA checks it again before it goes.
                                    </p>
                                    <p className="text-sm text-muted-foreground leading-relaxed">
                                        Want ARIA to suggest a calmer version for you? Suggested rewrites are part of {upgradePlanName}.{' '}
                                        <Link href="/settings/billing" className="font-semibold text-cg-sage-dark underline underline-offset-2">
                                            See plans
                                        </Link>
                                    </p>
                                </div>
                            </>
                        ) : (
                            <>
                                <p className="text-sm font-semibold text-cg-sage-dark flex items-center gap-1">
                                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                    ARIA&apos;s suggestion
                                </p>
                                <div className="rounded-xl bg-cg-sage-subtle border border-border p-3 min-h-[80px]">
                                    {payload.suggested_rewrite ? (
                                        <p className="text-sm text-foreground leading-relaxed">{payload.suggested_rewrite}</p>
                                    ) : (
                                        <p className="text-sm text-muted-foreground italic">
                                            ARIA couldn&apos;t suggest a rewrite this time. Edit your message, then send it.
                                        </p>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {/* Court reminder */}
                <div className="mx-5 mb-3 flex items-center gap-2 px-3 py-2 rounded-lg bg-muted border border-border">
                    <Scale className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                    <p className="text-sm text-muted-foreground leading-relaxed">
                        This is part of your message record.
                    </p>
                </div>

                {/* Action buttons */}
                <div className="flex flex-col sm:flex-row gap-2 px-5 pb-5">
                    {/* Use ARIA's version */}
                    {!editingRewrite && payload.suggested_rewrite && (
                        <Button onClick={handleUseRewrite} disabled={isSending} className="flex-1">
                            <Send className="h-4 w-4" aria-hidden="true" />
                            Send ARIA&apos;s version
                        </Button>
                    )}

                    {/* Edit before sending */}
                    {!editingRewrite ? (
                        <Button variant="outline" onClick={handleStartEdit} disabled={isSending}>
                            <Edit3 className="h-4 w-4" aria-hidden="true" />
                            {rewritesOffPlan ? 'Edit your message' : 'Edit message first'}
                        </Button>
                    ) : (
                        <Button onClick={handleConfirmEdit} disabled={isSending || !editedContent.trim()} className="flex-1">
                            <Send className="h-4 w-4" aria-hidden="true" />
                            Send edited message
                        </Button>
                    )}

                    {/* Send Original — Standard mode only */}
                    {!isStrict && payload.can_send_anyway !== false && onSendOriginal && !editingRewrite && (
                        <Button
                            variant="ghost"
                            onClick={onSendOriginal}
                            disabled={isSending}
                            className="text-muted-foreground"
                        >
                            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                            Send my original
                            <span className="sr-only"> (it will be logged)</span>
                        </Button>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
