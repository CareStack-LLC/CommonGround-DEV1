'use client';

import { useState } from 'react';
import { Shield, ChevronDown, ChevronUp, Send, X } from 'lucide-react';

interface ARIAReplySuggestionProps {
    messageId: string;
    suggestions: string[];
    onUse: (suggestion: string, index: number) => void;
}

/**
 * ARIA v2 Reply Suggestion Card
 *
 * Displayed below an incoming message when ARIA has generated reply suggestions.
 * "Use this reply" fills the compose box via onUse. The card is collapsible and dismissible.
 */
export function ARIAReplySuggestion({
    messageId,
    suggestions,
    onUse,
}: ARIAReplySuggestionProps) {
    const [isExpanded, setIsExpanded] = useState(true);
    const [dismissed, setDismissed] = useState(false);

    if (dismissed || suggestions.length === 0) return null;

    const panelId = `aria-reply-suggestions-${messageId}`;

    return (
        <div className="mt-2 rounded-xl border border-border bg-cg-sage-subtle overflow-hidden text-sm">
            {/* Header: toggle and dismiss are sibling buttons (a button can't contain a button) */}
            <div className="flex items-center gap-1 pr-1">
                <button
                    type="button"
                    className="flex-1 min-h-11 flex items-center gap-2 px-3 py-2 hover:bg-card/60 transition-colors"
                    onClick={() => setIsExpanded((v) => !v)}
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                >
                    <Shield className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
                    <span className="flex-1 text-left text-sm font-semibold text-cg-sage-dark">
                        ARIA suggests a reply
                    </span>
                    {isExpanded ? (
                        <ChevronUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    ) : (
                        <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setDismissed(true)}
                    aria-label="Dismiss reply suggestions"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-card/60"
                >
                    <X className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>

            {/* Suggestions */}
            {isExpanded && (
                <ul id={panelId} className="px-3 pb-3 space-y-2">
                    {suggestions.map((s, i) => (
                        <li
                            key={i}
                            className="flex flex-col sm:flex-row sm:items-start gap-2 p-3 rounded-lg bg-card border border-border"
                        >
                            <p className="flex-1 text-sm text-foreground leading-relaxed">{s}</p>
                            <button
                                type="button"
                                onClick={() => onUse(s, i)}
                                className="flex-shrink-0 min-h-11 inline-flex items-center justify-center gap-1 px-3 rounded-lg bg-cg-sage text-white text-sm font-medium hover:bg-cg-sage-dark transition-colors"
                            >
                                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                Use this reply
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
