'use client';

import { ARIAAnalysisResponse } from '@/lib/api';
import {
  Sparkles,
  CheckCircle,
  AlertTriangle,
  Send,
  Shield,
  Flame,
  TrendingUp,
  Lightbulb,
  Scale,
  Moon,
  Zap,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ARIAInterventionProps {
  analysis: ARIAAnalysisResponse;
  originalMessage: string;
  onSendAnyway: () => void;
  onCancel: () => void;
}

const TIME_SIGNALS: Record<string, { label: string; icon: LucideIcon }> = {
  late_night: { label: 'Late night', icon: Moon },
  message_storm: { label: 'Rapid messages', icon: Zap },
  silence_to_flood: { label: 'Silence then many messages', icon: Waves },
  sustained_campaign: { label: 'Sustained pattern', icon: TrendingUp },
};

const sectionLabel = 'text-sm font-semibold text-muted-foreground mb-2';

/**
 * ARIA intervention dialog (Radix).
 *
 * Opens over the compose box when ARIA flags a message. Escape, the close
 * button and "Edit message" all return the parent to their draft; focus goes
 * back to where it was.
 */
export function ARIAIntervention({
  analysis,
  onSendAnyway,
  onCancel,
}: ARIAInterventionProps) {
  const getLevelConfig = (level: string, isBlocked: boolean) => {
    if (isBlocked) {
      return {
        accent: 'bg-cg-error',
        icon: <Shield className="h-6 w-6 text-cg-error" aria-hidden="true" />,
        title: "This message can't be sent",
        subtitle: 'It includes language that can’t be sent. You can rewrite it.',
      };
    }

    switch (level) {
      case 'green':
        return {
          accent: 'bg-cg-sage',
          icon: <CheckCircle className="h-6 w-6 text-cg-sage" aria-hidden="true" />,
          title: 'Your message looks calm',
          subtitle: 'ARIA didn’t find anything likely to raise the temperature.',
        };
      case 'yellow':
        return {
          accent: 'bg-cg-amber',
          icon: <Sparkles className="h-6 w-6 text-cg-amber-dark" aria-hidden="true" />,
          title: 'Tone check',
          subtitle: 'This message might be read differently than you mean it.',
        };
      case 'orange':
        return {
          accent: 'bg-cg-amber',
          icon: <AlertTriangle className="h-6 w-6 text-cg-amber-dark" aria-hidden="true" />,
          title: 'ARIA suggests a calmer way to say this',
          subtitle: 'This message is likely to start an argument.',
        };
      default:
        return {
          accent: 'bg-cg-amber',
          icon: <Sparkles className="h-6 w-6 text-cg-amber-dark" aria-hidden="true" />,
          title: 'ARIA review',
          subtitle: 'ARIA has finished checking your message.',
        };
    }
  };

  const config = getLevelConfig(analysis.toxicity_level, analysis.block_send || false);
  const canSendAnyway = !analysis.block_send;

  const getCategoryColor = (category: string) => {
    const cat = category.toLowerCase();
    if (['hate_speech', 'sexual_harassment', 'threatening'].includes(cat)) return 'bg-cg-error';
    return 'bg-cg-amber';
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto p-0 gap-0">
        <div aria-hidden="true" className={`h-1 ${config.accent}`} />
        <div className="p-6">
          <DialogHeader className="flex-row items-start gap-4 space-y-0 pr-8 text-left">
            <span aria-hidden="true" className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center flex-shrink-0">
              {config.icon}
            </span>
            <span className="flex-1 min-w-0 pt-1 space-y-1">
              <DialogTitle className="text-xl font-bold leading-snug" style={{ fontFamily: 'var(--font-serif)' }}>
                {config.title}
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                {config.subtitle}
              </DialogDescription>
            </span>
          </DialogHeader>

          {/* AI Explanation */}
          {analysis.explanation && (
            <p className="mt-5 text-foreground text-sm leading-relaxed bg-muted p-4 rounded-xl border border-border">
              {analysis.explanation}
            </p>
          )}

          {/* Categories */}
          {analysis.categories && analysis.categories.length > 0 && (
            <div className="mt-5 rounded-xl p-4 border border-border space-y-3">
              <p className={sectionLabel}>What ARIA noticed</p>
              <ul className="space-y-3">
                {analysis.categories.map((category, idx) => (
                  <li key={idx} className="flex items-center gap-3 text-sm">
                    <span aria-hidden="true" className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${getCategoryColor(category)}`} />
                    <span className="text-foreground font-medium">
                      {category.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}
                    </span>
                    {analysis.triggers && analysis.triggers[idx] && (
                      <span className="text-muted-foreground text-sm ml-auto truncate max-w-[150px]">
                        &ldquo;{analysis.triggers[idx]}&rdquo;
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* V2: Window Heat */}
          {(analysis.window_heat_score != null && analysis.window_heat_score > 0) && (
            <div className="mt-4 flex items-center gap-2">
              <Flame className="h-4 w-4 text-cg-amber-dark flex-shrink-0" aria-hidden="true" />
              <span className="text-sm font-medium text-muted-foreground">Conversation heat</span>
              <div
                className="flex-1 h-2 bg-[var(--portal-border)] rounded-full overflow-hidden"
                role="progressbar"
                aria-valuenow={analysis.window_heat_score}
                aria-valuemin={0}
                aria-valuemax={5}
                aria-label={`Conversation heat: ${analysis.window_heat_score.toFixed(1)} out of 5`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-700 ease-out ${analysis.window_heat_score >= 3.5 ? 'bg-cg-heat-high' : 'bg-cg-heat'}`}
                  style={{ width: `${Math.min((analysis.window_heat_score / 5) * 100, 100)}%` }}
                />
              </div>
              <span className="text-sm font-semibold tabular-nums text-muted-foreground">
                {analysis.window_heat_score.toFixed(1)}/5
              </span>
            </div>
          )}

          {/* V2: Domain Score Bars */}
          {analysis.domain_scores && Object.keys(analysis.domain_scores).length > 0 && (
            <div className="mt-4 rounded-xl p-4 border border-border space-y-2">
              <p className={sectionLabel}>Patterns ARIA scored</p>
              {Object.entries(analysis.domain_scores)
                .filter(([, score]) => (score as number) > 0)
                .sort(([, a], [, b]) => (b as number) - (a as number))
                .map(([domain, score]) => (
                  <div key={domain} className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground w-28 truncate capitalize">{domain.replace(/_/g, ' ')}</span>
                    <div
                      className="flex-1 h-1.5 bg-[var(--portal-border)] rounded-full overflow-hidden"
                      role="progressbar"
                      aria-valuenow={score as number}
                      aria-valuemin={0}
                      aria-valuemax={1}
                      aria-label={`${domain} score: ${Math.round((score as number) * 100)}%`}
                    >
                      <div
                        className={`h-full rounded-full ${(score as number) >= 0.7 ? 'bg-cg-heat-high' : 'bg-cg-heat'}`}
                        style={{ width: `${Math.min((score as number) * 100, 100)}%` }}
                      />
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-muted-foreground w-10 text-right">
                      {Math.round((score as number) * 100)}%
                    </span>
                  </div>
                ))}
            </div>
          )}

          {/* V2: Session Patterns */}
          {analysis.session_patterns && analysis.session_patterns.length > 0 && (
            <div className="mt-4 flex items-start gap-2 px-4 py-3 rounded-xl bg-cg-pattern-subtle border border-cg-pattern/20">
              <TrendingUp className="h-4 w-4 text-cg-amber-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-cg-amber-dark mb-1">Recurring patterns</p>
                <p className="text-sm text-foreground leading-relaxed">
                  {analysis.session_patterns.join(' · ')}
                </p>
              </div>
            </div>
          )}

          {/* V2: Recipient Coaching */}
          {analysis.recipient_coaching && (
            <div className="mt-4 flex items-start gap-2 px-4 py-3 rounded-xl bg-cg-coaching-subtle border border-cg-coaching/20">
              <Lightbulb className="h-4 w-4 text-cg-coaching flex-shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-cg-coaching mb-1">ARIA coaching tip</p>
                <p className="text-sm text-foreground leading-relaxed">
                  {analysis.recipient_coaching}
                </p>
              </div>
            </div>
          )}

          {/* V2: Time Signal Badges */}
          {analysis.time_frequency_flags && analysis.time_frequency_flags.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Timing patterns">
              {analysis.time_frequency_flags.map((signal) => {
                const cfg = TIME_SIGNALS[signal];
                const Icon = cfg?.icon ?? Zap;
                return (
                  <li
                    key={signal}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-sm font-semibold bg-cg-time-signal-subtle text-cg-slate-dark border border-cg-time-signal/20"
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {cfg?.label ?? signal.replace(/_/g, ' ')}
                  </li>
                );
              })}
            </ul>
          )}

          {/* V2: Legal Flags */}
          {analysis.legal_flags && analysis.legal_flags.length > 0 && (
            <div className="mt-4 flex items-start gap-2 px-4 py-3 rounded-xl bg-cg-legal-subtle border border-cg-legal/20">
              <Scale className="h-4 w-4 text-cg-error-dark flex-shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-cg-error-dark mb-1">Legal concern</p>
                <p className="text-sm text-foreground leading-relaxed">
                  {analysis.legal_flags.map(f => f.replace(/_/g, ' ')).join(', ')}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-6 pb-6 pt-2">
          <div className="flex flex-col sm:flex-row gap-3">
            <Button variant="outline" onClick={onCancel} className="flex-1">
              Edit message
            </Button>

            {canSendAnyway ? (
              <Button variant="ghost" onClick={onSendAnyway} className="flex-1">
                <Send className="h-4 w-4" aria-hidden="true" />
                Send as written
              </Button>
            ) : (
              <p className="flex-1 px-6 py-3 bg-muted text-foreground font-semibold rounded-xl text-center border border-border">
                Rewrite this message to send it
              </p>
            )}
          </div>

          {canSendAnyway && analysis.toxicity_level !== 'green' && (
            <p className="mt-4 text-sm text-center text-muted-foreground font-medium">
              <Shield className="w-3.5 h-3.5 inline mr-1 mb-0.5" aria-hidden="true" />
              Messages are kept in your court-ready record.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
