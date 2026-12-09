'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Shield,
  Send,
  ToggleLeft,
  ToggleRight,
  CheckCircle2,
  MessageCircle,
  Sparkles,
  ArrowRight,
  X,
} from 'lucide-react';
import { fallbackAnalyze, fallbackCoparentReply } from './aria-demo-fallback';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ARIAAnalysis {
  toxicity_level: string;
  toxicity_score: number;
  categories: string[];
  triggers: string[];
  explanation: string;
  suggestion: string | null;
  is_flagged: boolean;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'coparent';
  text: string;
  original?: string;
  timestamp: Date;
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

let _apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
if (_apiUrl.endsWith('/')) _apiUrl = _apiUrl.slice(0, -1);
if (!_apiUrl.endsWith('/api/v1')) _apiUrl += '/api/v1';
const API_URL = _apiUrl;

async function analyzeMessage(content: string, conversationHistory?: { role: string; text: string }[], forceRewrite = false): Promise<ARIAAnalysis> {
  const res = await fetch(`${API_URL}/demo/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, conversation_history: conversationHistory || [], force_rewrite: forceRewrite }),
  });
  if (!res.ok) throw new Error('Analysis failed');
  return res.json();
}

async function getCoparentReply(
  conversationHistory: { role: string; text: string }[],
  userMessage: string,
  ariaEnabled: boolean,
): Promise<{ reply: string; aria_analysis: ARIAAnalysis; rewritten_reply: string | null }> {
  const res = await fetch(`${API_URL}/demo/coparent-reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scenario: 'schedule',
      conversation_history: conversationHistory,
      user_message: userMessage,
      aria_enabled: ariaEnabled,
    }),
  });
  if (!res.ok) throw new Error('Reply generation failed');
  return res.json();
}

// ---------------------------------------------------------------------------
// Category labels
// ---------------------------------------------------------------------------

const CATEGORY_LABELS: Record<string, string> = {
  hostility: 'Hostility', blame: 'Blame', passive_aggressive: 'Passive Aggressive',
  manipulation: 'Manipulation', dismissive: 'Dismissive', threatening: 'Threatening',
  profanity: 'Profanity', custody_weaponization: 'Custody Weaponization',
  financial_coercion: 'Financial Coercion', hate_speech: 'Hate Speech',
  sexual_harassment: 'Sexual Harassment', insult: 'Insult', sarcasm: 'Sarcasm',
  all_caps: 'Aggressive Tone',
};

const CATEGORY_COLORS: Record<string, string> = {
  hostility: 'var(--cg-error)', blame: 'var(--cg-amber)', passive_aggressive: 'var(--cg-amber)',
  manipulation: 'var(--cg-slate-light)', dismissive: '#6b7280', threatening: 'var(--cg-error)',
  profanity: 'var(--cg-error)', custody_weaponization: 'var(--cg-error-dark)', financial_coercion: 'var(--cg-amber-dark)',
  hate_speech: 'var(--cg-error-deep)', sexual_harassment: 'var(--cg-error-dark)', insult: 'var(--cg-amber-dark)',
  sarcasm: '#a3a3a3', all_caps: 'var(--cg-amber)',
};

/* Tap-to-try messages: three that ARIA catches, one calm one it lets through. */
/* Checked against production ARIA: the first three are flagged, the last passes. */
const EXAMPLES = [
  "You're always late. Do you even care about the kids?",
  'Fine. Keep them. You always get your way.',
  'Typical. You never think about anyone but yourself.',
  'Can we swap Saturday for Sunday this week?',
];

const TAUNTS = [
  "ARIA caught that before it sent.",
  "Here's a calmer way to say it.",
  "Same point, less heat.",
  "That one would have started a fight.",
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function HomeARIADemo() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'opener',
      role: 'coparent',
      text: "We need to talk about the schedule. You keep messing it up and honestly the kids are done with it.",
      timestamp: new Date(),
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [ariaEnabled, setAriaEnabled] = useState(true);
  // The last message sent with ARIA off, so the visitor can resend it with ARIA on.
  const [lastRaw, setLastRaw] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingIntervention, setPendingIntervention] = useState<{
    analysis: ARIAAnalysis;
    originalText: string;
  } | null>(null);
  const [currentTaunt, setCurrentTaunt] = useState('');
  const [offlineMode, setOfflineMode] = useState(false);

  const chatContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Scroll only the chat container, not the page
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [messages]);
  useEffect(() => {
    if (!pendingIntervention) {
      // Re-focus input without scrolling the page
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [pendingIntervention]);

  const sendMessage = useCallback(async (text: string, isRewrite = false, originalText?: string, aria: boolean = ariaEnabled) => {
    if (!text.trim()) return;

    const msg: ChatMessage = {
      id: crypto.randomUUID(), role: 'user', text,
      original: isRewrite ? originalText : undefined,
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, msg]);
    setInputText('');
    setIsLoading(true);

    try {
      const history = [...messages, msg].map(m => ({ role: m.role, text: m.text }));
      let result;
      try {
        result = await getCoparentReply(history, text, aria);
      } catch (err) {
        // Backend unreachable — keep the demo alive with a local simulation.
        console.error('Falling back to offline demo reply:', err);
        result = fallbackCoparentReply('schedule', history, text, aria);
        setOfflineMode(true);
      }

      const coparentMsg: ChatMessage = {
        id: crypto.randomUUID(), role: 'coparent',
        text: aria && result.rewritten_reply ? result.rewritten_reply : result.reply,
        original: aria && result.rewritten_reply ? result.reply : undefined,
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, coparentMsg]);
    } finally {
      setIsLoading(false);
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [messages, ariaEnabled]);  // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Send a message the way the app does: with ARIA on, a message that would
   * start a fight stops at a suggestion card (use it, edit it, or send yours);
   * a calm message goes straight through.
   */
  const runSend = async (text: string, withAria: boolean, forceSuggestion = false) => {
    if (!text.trim() || isLoading) return;
    if (withAria) {
      setIsLoading(true);
      const history = messages.slice(-6).map(m => ({ role: m.role, text: m.text }));
      let analysis;
      try {
        analysis = await analyzeMessage(text, history, forceSuggestion);
      } catch (err) {
        // Backend unreachable: analyze locally so ARIA still catches it.
        console.error('Falling back to offline demo analysis:', err);
        analysis = fallbackAnalyze(text, forceSuggestion);
        setOfflineMode(true);
      } finally {
        setIsLoading(false);
      }
      setLastRaw(null);
      if (analysis.suggestion && (analysis.is_flagged || forceSuggestion)) {
        setCurrentTaunt(TAUNTS[Math.floor(Math.random() * TAUNTS.length)]);
        setPendingIntervention({ analysis, originalText: text });
        setInputText('');
        return;
      }
      await sendMessage(text, false, undefined, true);
      return;
    }
    setLastRaw(text);
    await sendMessage(text, false, undefined, false);
  };

  const handleSend = () => runSend(inputText, ariaEnabled);

  /** Resend the last ARIA-off message with ARIA on, to compare. */
  const resendWithAria = async () => {
    if (!lastRaw) return;
    const text = lastRaw;
    setAriaEnabled(true);
    // Comparison mode: always show ARIA's calmer version, even for borderline messages.
    await runSend(text, true, true);
  };

  const handleEditSuggestion = () => {
    if (!pendingIntervention) return;
    setInputText(pendingIntervention.analysis.suggestion || pendingIntervention.originalText);
    setPendingIntervention(null);
  };

  const handleAcceptSuggestion = async () => {
    if (!pendingIntervention) return;
    setPendingIntervention(null);
    await sendMessage(pendingIntervention.analysis.suggestion!, true, pendingIntervention.originalText, true);
  };

  const handleSendOriginal = async () => {
    if (!pendingIntervention) return;
    const text = pendingIntervention.originalText;
    setPendingIntervention(null);
    await sendMessage(text, false, undefined, true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  return (
    <div className="grid lg:grid-cols-5 gap-8 lg:gap-12 items-start">
      {/* Left side — copy */}
      <div className="lg:col-span-2">
        <h2
          className="text-3xl sm:text-4xl mb-4"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          Type the text you&apos;re{' '}
          <span className="text-cg-amber">tempted to send.</span>
        </h2>
        <p className="text-lg text-white/80 mb-4 leading-relaxed">
          The one you&apos;d regret by morning. ARIA, our message coach, suggests a calmer way to say it before it sends. You keep your point; the other parent gets fewer reasons to fight.
        </p>
        <ol className="text-base text-white/80 mb-6 space-y-2 list-decimal pl-5 marker:text-cg-amber">
          <li>Tap an example, or type your own.</li>
          <li>See what ARIA suggests, then choose: use it, edit it, or send yours.</li>
          <li>Switch ARIA off and send it again to see how it lands without help.</li>
        </ol>

        <Link
          href="/aria"
          className="inline-flex items-center gap-2 text-cg-amber font-medium hover:text-cg-amber/80 transition-colors text-sm"
        >
          How ARIA keeps conversations civil
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      {/* Right side — live chat */}
      <div className="lg:col-span-3">
        <div className="bg-white/10 rounded-2xl sm:rounded-3xl border border-white/20 overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 bg-white/10 rounded-full flex items-center justify-center">
                <MessageCircle className="w-4 h-4 text-white/60" />
              </div>
              <div>
                <p className="text-white text-sm font-medium">The other parent (simulated)</p>
                <p className="text-white/70 text-xs">About this weekend</p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={ariaEnabled}
              aria-label="ARIA message coach"
              onClick={() => { setAriaEnabled(!ariaEnabled); setLastRaw(null); }}
              className={`
                flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all
                ${ariaEnabled
                  ? 'bg-cg-sage/30 text-white border border-cg-sage/40'
                  : 'bg-white/10 text-white/90 border border-white/20'
                }
              `}
            >
              {ariaEnabled ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
              ARIA {ariaEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Messages */}
          <div ref={chatContainerRef} className="h-[300px] sm:h-[340px] overflow-y-auto px-4 sm:px-5 py-3 space-y-3" style={{ background: 'rgba(11,20,26,0.6)' }}>
            {messages.map(msg => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className="max-w-[85%] space-y-1">
                  {msg.original && (
                    <div className={`text-xs px-2.5 py-1.5 rounded-lg mb-0.5 bg-cg-error/20 text-[#FCA5A5] line-through ${msg.role === 'user' ? 'text-right' : ''}`}>
                      {msg.original}
                    </div>
                  )}
                  <div className={`
                    px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed
                    ${msg.role === 'user'
                      ? 'bg-cg-sage-dark text-white rounded-br-md'
                      : 'bg-white/10 text-white/90 rounded-bl-md border border-white/10'
                    }
                  `}>
                    {msg.text}
                  </div>
                  {msg.original && (
                    <div className={`flex items-center gap-1 text-xs ${msg.role === 'user' ? 'justify-end' : ''}`}>
                      <Shield className="w-2.5 h-2.5 text-cg-sage" />
                      <span className="text-cg-sage">Rewritten by ARIA</span>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-white/10 rounded-2xl rounded-bl-md px-3.5 py-2.5 border border-white/10">
                  <div className="flex gap-1">
                    <div className="w-1.5 h-1.5 bg-white/40 rounded-full animate-pulse" style={{ animationDelay: '0ms' }} />
                    <div className="w-1.5 h-1.5 bg-white/40 rounded-full animate-pulse" style={{ animationDelay: '150ms' }} />
                    <div className="w-1.5 h-1.5 bg-white/40 rounded-full animate-pulse" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              </div>
            )}

            {lastRaw && !ariaEnabled && !isLoading && (
              <div className="rounded-xl border border-cg-amber/40 bg-cg-amber/10 px-3.5 py-3 text-sm text-white/90">
                <p className="mb-2">That&apos;s how it landed without ARIA.</p>
                <button
                  type="button"
                  onClick={resendWithAria}
                  className="inline-flex items-center gap-1.5 rounded-full bg-cg-sage px-4 py-2 text-xs font-semibold text-white hover:bg-cg-sage-dark transition-colors"
                >
                  <Shield className="w-3.5 h-3.5" aria-hidden="true" /> Send it again with ARIA on
                </button>
              </div>
            )}
          </div>

          {/* Intervention Panel */}
          {pendingIntervention && (
            <div className="border-t border-cg-sage/40 bg-cg-sage/10 px-4 sm:px-5 py-4">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 bg-cg-sage/20 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Shield className="w-4 h-4 text-cg-sage" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm font-semibold mb-1">{currentTaunt}</p>
                  <p className="text-white/60 text-xs mb-3 line-clamp-2">{pendingIntervention.analysis.explanation}</p>

                  {/* Category badges */}
                  <div className="flex flex-wrap gap-1 mb-3">
                    {pendingIntervention.analysis.categories.slice(0, 3).map(cat => (
                      <span
                        key={cat}
                        className="text-xs px-2 py-0.5 rounded-full font-medium"
                        style={{
                          backgroundColor: (CATEGORY_COLORS[cat] || '#6b7280') + '30',
                          color: CATEGORY_COLORS[cat] || '#9ca3af',
                        }}
                      >
                        {CATEGORY_LABELS[cat] || cat}
                      </span>
                    ))}
                  </div>

                  {/* Before/After compact */}
                  <div className="space-y-1.5 mb-3">
                    <div className="bg-cg-error/15 rounded-lg px-3 py-2 border border-cg-error/20">
                      <p className="text-xs text-cg-error-light font-medium mb-0.5">Your message</p>
                      <p className="text-xs text-[#FCA5A5] line-clamp-2">{pendingIntervention.originalText}</p>
                    </div>
                    <div className="bg-white/10 rounded-lg px-3 py-2 border border-cg-sage/20">
                      <p className="text-xs text-cg-sage font-medium mb-0.5">ARIA&apos;s suggestion</p>
                      <p className="text-xs text-white/80 line-clamp-2">{pendingIntervention.analysis.suggestion}</p>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={handleAcceptSuggestion}
                      className="flex items-center gap-1.5 bg-cg-sage hover:bg-cg-sage-dark text-white text-xs font-medium rounded-full px-4 py-1.5 transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Use suggestion
                    </button>
                    <button
                      onClick={handleEditSuggestion}
                      className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white text-xs font-medium rounded-full px-4 py-1.5 transition-colors"
                    >
                      Edit it
                    </button>
                    <button
                      onClick={handleSendOriginal}
                      className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white/70 text-xs font-medium rounded-full px-4 py-1.5 transition-colors"
                    >
                      Send mine anyway
                    </button>
                    <button aria-label="Close" onClick={() => setPendingIntervention(null)} className="text-white/70 hover:text-white ml-auto">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Input */}
          {!pendingIntervention && (
            <div className="border-t border-white/10 px-4 sm:px-5 py-3">
              <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Example messages">
                <span className="text-xs text-white/75">Try one:</span>
                {EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    disabled={isLoading}
                    onClick={() => runSend(example, ariaEnabled)}
                    className="rounded-full border border-white/25 px-3 py-1.5 text-xs text-white/90 text-left hover:bg-white/10 hover:border-white/40 disabled:opacity-50 transition-colors"
                  >
                    {example}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={inputText}
                  onChange={e => setInputText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={isLoading ? 'Waiting for a reply…' : 'Or type the text you’re tempted to send'}
                  disabled={isLoading}
                  // Mobile: text-base (16px) is required so iOS Safari doesn't
                  // auto-zoom into the input on focus — the demo chat window
                  // must stay fully in view so the user can see ARIA's
                  // responses without having to pinch-zoom back out.
                  // Desktop: drops to text-sm to match the visual density
                  // of the rest of the card.
                  className="flex-1 bg-white/10 border border-white/10 rounded-full px-4 py-2.5 text-base sm:text-sm text-white placeholder:text-white/60 focus:outline-none focus:ring-1 focus:ring-cg-sage focus:border-cg-sage/50 disabled:opacity-50 transition-all"
                  autoCapitalize="sentences"
                  autoComplete="off"
                  autoCorrect="on"
                />
                <button aria-label="Send message"
                  onClick={handleSend}
                  disabled={!inputText.trim() || isLoading}
                  className="w-10 h-10 bg-cg-sage hover:bg-cg-sage-dark text-white rounded-full flex items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed flex-shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
              {ariaEnabled && (
                <div className="mt-1.5 px-1 space-y-0.5">
                  <p className="text-xs text-white/70 flex items-center gap-1">
                    <Shield className="w-2.5 h-2.5" aria-hidden="true" /> ARIA checks each message before it sends
                  </p>
                  <p className="text-xs text-white/70 italic">
                    The <span className="text-[#FCA5A5] line-through">crossed-out text</span> shows what you typed. In the app, ARIA suggests a calmer version; you can send it, edit it, or send your own words, and your choice is recorded. Threats, hate speech and sexual harassment are blocked outright.
                  </p>
                </div>
              )}
              {offlineMode && (
                <p className="mt-1.5 px-1 text-xs text-white/70 flex items-center gap-1">
                  <Sparkles className="w-2.5 h-2.5 text-cg-amber" /> Offline preview — showing a simulated ARIA response. The full ARIA runs live inside the app.
                </p>
              )}
            </div>
          )}
        </div>
        <p className="text-center text-xs text-white/75 mt-3 flex items-center justify-center gap-1.5">
          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
          Demo with a simulated co-parent. Nothing you type reaches a real person.
        </p>
      </div>
    </div>
  );
}
