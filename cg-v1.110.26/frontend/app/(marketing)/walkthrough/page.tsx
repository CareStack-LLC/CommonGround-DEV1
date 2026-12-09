'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Shield,
  Send,
  ToggleLeft,
  ToggleRight,
  AlertTriangle,
  CheckCircle2,
  BarChart3,
  MessageSquare,
  Calendar,
  Stethoscope,
  DollarSign,
  Gift,
  MessageCircle,
  Heart,
  ArrowRight,
  Sparkles,
  X,
  ChevronDown,
  Scale,
  Check,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
} from 'recharts';
import { EarlyAdopterForm } from '@/components/marketing/early-adopter-form';
import { EARLY_ACCESS } from '@/lib/early-access';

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
  ariaAnalysis?: ARIAAnalysis;
  timestamp: Date;
}

interface Intervention {
  original: string;
  suggestion: string;
  categories: string[];
  accepted: boolean;
  score: number;
}

type Scenario = 'schedule' | 'medical' | 'financial' | 'holiday' | 'communication' | 'new_partner';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

let _apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
if (_apiUrl.endsWith('/')) _apiUrl = _apiUrl.slice(0, -1);
if (!_apiUrl.endsWith('/api/v1')) _apiUrl += '/api/v1';
const API_URL = _apiUrl;

const SCENARIOS: { key: Scenario; label: string; description: string; icon: React.ElementType }[] = [
  { key: 'schedule', label: 'Schedule changes', description: 'Pickup times, weekend swaps, last-minute changes', icon: Calendar },
  { key: 'medical', label: 'Medical decisions', description: 'Doctor visits, medications, health insurance', icon: Stethoscope },
  { key: 'financial', label: 'Money and expenses', description: 'Child support, shared expenses, costs', icon: DollarSign },
  { key: 'holiday', label: 'Holiday plans', description: 'Who gets the kids, vacation scheduling', icon: Gift },
  { key: 'communication', label: 'Boundaries', description: 'Response times, boundaries, contact methods', icon: MessageCircle },
  { key: 'new_partner', label: 'A new partner', description: 'Introducing a new partner to the children', icon: Heart },
];

const CATEGORY_COLORS: Record<string, string> = {
  hostility: '#ef4444',
  blame: '#f97316',
  passive_aggressive: '#f59e0b',
  manipulation: '#8b5cf6',
  dismissive: '#6b7280',
  threatening: '#dc2626',
  profanity: '#e11d48',
  custody_weaponization: '#b91c1c',
  financial_coercion: '#d97706',
  hate_speech: '#7f1d1d',
  sexual_harassment: '#9f1239',
  insult: '#ea580c',
  sarcasm: '#a3a3a3',
  all_caps: '#fbbf24',
};

const CATEGORY_LABELS: Record<string, string> = {
  hostility: 'Hostility',
  blame: 'Blame & Gaslighting',
  passive_aggressive: 'Passive Aggressive',
  manipulation: 'Manipulation',
  dismissive: 'Dismissive',
  threatening: 'Threatening',
  profanity: 'Profanity',
  custody_weaponization: 'Custody Weaponization',
  financial_coercion: 'Financial Coercion',
  hate_speech: 'Hate Speech',
  sexual_harassment: 'Sexual Harassment',
  insult: 'Insult',
  sarcasm: 'Sarcasm',
  all_caps: 'Aggressive Tone',
};

const RISK_REVERSAL = EARLY_ACCESS.termsLine;

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

async function analyzeMessage(content: string): Promise<ARIAAnalysis> {
  const res = await fetch(`${API_URL}/demo/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) throw new Error('Analysis failed');
  return res.json();
}

async function getCoparentReply(
  scenario: string,
  conversationHistory: { role: string; text: string }[],
  userMessage: string,
  ariaEnabled: boolean,
): Promise<{ reply: string; aria_analysis: ARIAAnalysis; rewritten_reply: string | null }> {
  const res = await fetch(`${API_URL}/demo/coparent-reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scenario,
      conversation_history: conversationHistory,
      user_message: userMessage,
      aria_enabled: ariaEnabled,
    }),
  });
  if (!res.ok) throw new Error('Reply generation failed');
  return res.json();
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ARIADemoPage() {
  // State
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [ariaEnabled, setAriaEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [interventions, setInterventions] = useState<Intervention[]>([]);
  const [showReport, setShowReport] = useState(false);
  const [pendingIntervention, setPendingIntervention] = useState<{
    analysis: ARIAAnalysis;
    originalText: string;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const simulatorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Focus input after intervention dismissed
  useEffect(() => {
    if (!pendingIntervention && scenario) {
      inputRef.current?.focus();
    }
  }, [pendingIntervention, scenario]);

  const scrollToSimulator = () => {
    simulatorRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSelectScenario = (s: Scenario) => {
    setScenario(s);
    setMessages([]);
    setInterventions([]);
    setShowReport(false);
    setPendingIntervention(null);

    const openers: Record<Scenario, string> = {
      schedule: "We need to talk about the schedule. You keep messing it up and the kids are confused.",
      medical: "I took the kids to the doctor today. Don't bother asking, I made the decision.",
      financial: "Where's this month's payment? You're always late. The kids need things and you can't even handle that.",
      holiday: "I'm keeping the kids for Thanksgiving. They already know. Don't make this into a thing.",
      communication: "Stop texting me every 5 minutes. I'll respond when I feel like it.",
      new_partner: "I heard you have someone new around my kids. We need to talk about that right now.",
    };

    const opener = openers[s];
    const openerMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'coparent',
      text: opener,
      timestamp: new Date(),
    };
    setMessages([openerMsg]);

    setTimeout(() => simulatorRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  };

  const sendMessage = useCallback(async (text: string, isRewrite: boolean = false, originalText?: string) => {
    if (!scenario || !text.trim()) return;

    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text,
      original: isRewrite ? originalText : undefined,
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, msg]);
    setInputText('');
    setIsLoading(true);

    try {
      const history = [...messages, msg].map(m => ({ role: m.role, text: m.text }));
      const result = await getCoparentReply(scenario, history, text, ariaEnabled);

      const coparentMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'coparent',
        text: ariaEnabled && result.rewritten_reply ? result.rewritten_reply : result.reply,
        original: ariaEnabled && result.rewritten_reply ? result.reply : undefined,
        ariaAnalysis: result.aria_analysis,
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, coparentMsg]);

      if (result.aria_analysis.is_flagged && result.rewritten_reply) {
        setInterventions(prev => [
          ...prev,
          {
            original: result.reply,
            suggestion: result.rewritten_reply!,
            categories: result.aria_analysis.categories,
            accepted: ariaEnabled,
            score: result.aria_analysis.toxicity_score,
          },
        ]);
      }
    } catch (err) {
      console.error('Failed to get reply:', err);
    } finally {
      setIsLoading(false);
    }
  }, [scenario, messages, ariaEnabled]);

  const handleSend = async () => {
    if (!inputText.trim() || isLoading) return;

    if (ariaEnabled) {
      try {
        const analysis = await analyzeMessage(inputText);
        if (analysis.is_flagged && analysis.suggestion) {
          setPendingIntervention({ analysis, originalText: inputText });
          return;
        }
      } catch (err) {
        console.error('Analysis failed:', err);
      }
    }

    // Nothing to flag — send as written
    await sendMessage(inputText);
  };

  const handleAcceptSuggestion = async () => {
    if (!pendingIntervention) return;
    const { analysis, originalText } = pendingIntervention;

    setInterventions(prev => [
      ...prev,
      {
        original: originalText,
        suggestion: analysis.suggestion!,
        categories: analysis.categories,
        accepted: true,
        score: analysis.toxicity_score,
      },
    ]);
    setPendingIntervention(null);
    await sendMessage(analysis.suggestion!, true, originalText);
  };

  const handleSendOriginal = async () => {
    if (!pendingIntervention) return;
    const { analysis, originalText } = pendingIntervention;

    setInterventions(prev => [
      ...prev,
      {
        original: originalText,
        suggestion: analysis.suggestion!,
        categories: analysis.categories,
        accepted: false,
        score: analysis.toxicity_score,
      },
    ]);
    setPendingIntervention(null);
    await sendMessage(originalText);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Report data
  const totalMessages = messages.length;
  const totalInterventions = interventions.length;
  const acceptedInterventions = interventions.filter(i => i.accepted).length;
  const acceptanceRate = totalInterventions > 0 ? Math.round((acceptedInterventions / totalInterventions) * 100) : 0;

  const categoryBreakdown = interventions.reduce<Record<string, number>>((acc, i) => {
    i.categories.forEach(c => { acc[c] = (acc[c] || 0) + 1; });
    return acc;
  }, {});

  const chartData = Object.entries(categoryBreakdown)
    .map(([category, count]) => ({
      category: CATEGORY_LABELS[category] || category,
      count,
      fill: CATEGORY_COLORS[category] || '#6b7280',
    }))
    .sort((a, b) => b.count - a.count);

  const scoreTimeline = messages
    .filter(m => m.ariaAnalysis)
    .map((m, i) => ({
      message: i + 1,
      score: Math.round((m.ariaAnalysis!.toxicity_score) * 100),
    }));

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className="min-h-screen bg-cg-sand">
      {/* ======================== HERO SECTION ======================== */}
      <section className="pt-16 pb-12 lg:pt-24 lg:pb-16">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <p className="text-cg-amber font-medium mb-5 tracking-widest uppercase text-xs flex items-center justify-center gap-3">
            <span className="w-8 h-px bg-cg-amber/40" />
            Try ARIA
            <span className="w-8 h-px bg-cg-amber/40" />
          </p>

          <h1
            className="text-4xl sm:text-5xl lg:text-[3.5rem] text-foreground mb-6 leading-[1.15] text-balance"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            That text you want to send?{' '}
            <span className="text-cg-sage">Try it here first.</span>
          </h1>

          <p className="text-lg md:text-xl text-gray-600 max-w-2xl mx-auto leading-relaxed mb-10">
            A simulated parent sends a hard message. Reply the way you feel like replying, and see the calmer version ARIA, the message coach, suggests before anything sends.
          </p>

          {/* What's true in the app */}
          <div className="grid grid-cols-3 gap-4 max-w-lg mx-auto mb-10">
            {[
              { value: 'You decide', label: 'What sends', icon: CheckCircle2 },
              { value: 'Blocked', label: 'Threats', icon: Shield },
              { value: 'Kept', label: 'Every message', icon: Scale },
            ].map((stat, i) => (
              <div key={i} className="bg-white rounded-2xl border border-cg-sand-dark p-4">
                <div className="flex items-center justify-center mb-2">
                  <div className="w-8 h-8 bg-cg-sage/10 rounded-lg flex items-center justify-center">
                    <stat.icon className="w-4 h-4 text-cg-sage" />
                  </div>
                </div>
                <p className="text-xl font-bold text-foreground">{stat.value}</p>
                <p className="text-xs text-gray-500">{stat.label}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
            <Link
              href="/early-access"
              className="group inline-flex items-center gap-2 bg-cg-sage hover:bg-cg-sage-dark text-white font-semibold rounded-full px-8 py-4 text-lg transition-all hover:-translate-y-0.5 shadow-lg"
            >
              Get early access
              <ArrowRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
            </Link>
            <button
              type="button"
              onClick={scrollToSimulator}
              className="inline-flex items-center gap-2 text-foreground font-medium rounded-full px-6 py-3 hover:text-cg-sage transition-colors"
            >
              Try the demo below
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
          <p className="mt-5 text-sm text-gray-500">{RISK_REVERSAL}</p>
        </div>
      </section>

      {/* ======================== SIMULATOR SECTION ======================== */}
      <section ref={simulatorRef} className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <div className="text-center mb-12">
          <h2
            className="text-3xl sm:text-4xl text-foreground mb-4"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Pick a <span className="text-cg-sage">situation</span>
          </h2>
          <p className="text-lg text-gray-600 max-w-2xl mx-auto">
            Each one starts with a hard message from a simulated parent. ARIA is on, and you can turn it off to compare.
          </p>
        </div>

        {/* Scenario Picker */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-10">
          {SCENARIOS.map(s => {
            const Icon = s.icon;
            const isSelected = scenario === s.key;
            return (
              <button
                key={s.key}
                onClick={() => handleSelectScenario(s.key)}
                className={`
                  relative rounded-2xl p-5 text-left transition-all border-2
                  ${isSelected
                    ? 'border-cg-sage bg-cg-sage/5 shadow-md'
                    : 'border-cg-sand-dark bg-white hover:border-cg-sage/40 hover:shadow-sm'
                  }
                `}
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${isSelected ? 'bg-cg-sage/20' : 'bg-cg-sage/5'}`}>
                  <Icon className={`w-5 h-5 ${isSelected ? 'text-cg-sage' : 'text-cg-sage/60'}`} />
                </div>
                <h3 className={`font-semibold text-sm mb-1 ${isSelected ? 'text-cg-sage' : 'text-foreground'}`}>
                  {s.label}
                </h3>
                <p className="text-xs text-gray-500">{s.description}</p>
                {isSelected && (
                  <div className="absolute top-3 right-3 w-3 h-3 bg-cg-sage rounded-full" />
                )}
              </button>
            );
          })}
        </div>

        {/* Chat Interface */}
        {scenario && (
          <div className="bg-white rounded-3xl shadow-xl border border-cg-sand-dark overflow-hidden">
            {/* Chat Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-cg-slate/10 rounded-full flex items-center justify-center">
                  <MessageSquare className="w-5 h-5 text-cg-slate" />
                </div>
                <div>
                  <p className="font-semibold text-foreground text-sm">The other parent (simulated)</p>
                  <p className="text-xs text-gray-500">
                    {SCENARIOS.find(s => s.key === scenario)?.label}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-4">
                {/* ARIA Toggle */}
                <button
                  type="button"
                  aria-pressed={ariaEnabled}
                  onClick={() => setAriaEnabled(!ariaEnabled)}
                  className={`
                    flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-all
                    ${ariaEnabled
                      ? 'bg-cg-sage/10 text-cg-sage border border-cg-sage/30'
                      : 'bg-gray-100 text-gray-500 border border-gray-200'
                    }
                  `}
                >
                  {ariaEnabled ? (
                    <ToggleRight className="w-5 h-5" />
                  ) : (
                    <ToggleLeft className="w-5 h-5" />
                  )}
                  ARIA {ariaEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* Messages Area */}
            <div className="h-[460px] overflow-y-auto px-6 py-4 space-y-4 bg-[#fafbfc]">
              {messages.map(msg => (
                <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[75%] space-y-1`}>
                    {msg.original && (
                      <div className={`
                        text-xs px-3 py-2 rounded-xl mb-1
                        ${msg.role === 'user'
                          ? 'bg-cg-error-subtle text-cg-error line-through text-right'
                          : 'bg-cg-error-subtle text-cg-error line-through'
                        }
                      `}>
                        {msg.original}
                      </div>
                    )}
                    <div className={`
                      px-4 py-3 rounded-2xl text-sm leading-relaxed
                      ${msg.role === 'user'
                        ? 'bg-cg-sage text-white rounded-br-md'
                        : 'bg-white text-foreground border border-gray-200 rounded-bl-md shadow-sm'
                      }
                    `}>
                      {msg.text}
                    </div>
                    {msg.original && (
                      <div className={`flex items-center gap-1 text-xs ${msg.role === 'user' ? 'justify-end' : ''}`}>
                        <Shield className="w-3 h-3 text-cg-sage" />
                        <span className="text-cg-sage font-medium">Rewritten by ARIA</span>
                      </div>
                    )}
                    {msg.role === 'coparent' && msg.ariaAnalysis?.is_flagged && !msg.original && !ariaEnabled && (
                      <div className="flex items-center gap-1 text-xs">
                        <AlertTriangle className="w-3 h-3 text-amber-500" />
                        <span className="text-amber-600">
                          {msg.ariaAnalysis.categories.map(c => CATEGORY_LABELS[c] || c).join(', ')}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {isLoading && (
                <div className="flex justify-start">
                  <div className="bg-white border border-gray-200 rounded-2xl rounded-bl-md px-4 py-3 shadow-sm">
                    <div className="flex gap-1">
                      <div className="w-2 h-2 bg-gray-300 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                      <div className="w-2 h-2 bg-gray-300 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                      <div className="w-2 h-2 bg-gray-300 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            {/* ARIA Intervention Panel */}
            {pendingIntervention && (
              <div className="border-t-2 border-cg-sage bg-cg-sage/5 px-6 py-5">
                <div className="flex items-start gap-3 mb-4">
                  <div className="w-10 h-10 bg-cg-sage/20 rounded-xl flex items-center justify-center flex-shrink-0">
                    <Shield className="w-5 h-5 text-cg-sage" />
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold text-foreground text-sm mb-1">
                      ARIA suggests a calmer way to say this
                    </h4>
                    <p className="text-xs text-gray-600 mb-3">{pendingIntervention.analysis.explanation}</p>

                    {/* Categories */}
                    <div className="flex flex-wrap gap-1.5 mb-4">
                      {pendingIntervention.analysis.categories.map(cat => (
                        <span
                          key={cat}
                          className="text-xs px-2 py-0.5 rounded-full font-medium"
                          style={{
                            backgroundColor: (CATEGORY_COLORS[cat] || '#6b7280') + '20',
                            color: CATEGORY_COLORS[cat] || '#6b7280',
                          }}
                        >
                          {CATEGORY_LABELS[cat] || cat}
                        </span>
                      ))}
                    </div>

                    {/* Before / After */}
                    <div className="space-y-2 mb-4">
                      <div className="bg-cg-error-subtle border border-cg-error/20 rounded-xl px-4 py-2.5">
                        <p className="text-xs text-cg-error font-medium mb-1">Your message</p>
                        <p className="text-sm text-cg-error">{pendingIntervention.originalText}</p>
                      </div>
                      <div className="bg-white border border-cg-sage/20 rounded-xl px-4 py-2.5">
                        <p className="text-xs text-cg-sage font-medium mb-1">ARIA&apos;s suggestion</p>
                        <p className="text-sm text-foreground">{pendingIntervention.analysis.suggestion}</p>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex gap-3">
                      <button
                        onClick={handleAcceptSuggestion}
                        className="flex items-center gap-2 bg-cg-sage hover:bg-cg-sage-dark text-white text-sm font-medium rounded-full px-5 py-2 transition-colors"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Use suggestion
                      </button>
                      <button
                        onClick={handleSendOriginal}
                        className="flex items-center gap-2 bg-white hover:bg-gray-50 text-gray-600 text-sm font-medium rounded-full px-5 py-2 border border-gray-200 transition-colors"
                      >
                        Send my original
                      </button>
                      <button aria-label="Close"
                        onClick={() => setPendingIntervention(null)}
                        className="flex items-center gap-2 text-gray-400 hover:text-gray-600 text-sm transition-colors ml-auto"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Input Area */}
            {!pendingIntervention && (
              <div className="border-t border-gray-100 px-6 py-4 bg-white">
                <div className="flex items-center gap-3">
                  <input
                    ref={inputRef}
                    type="text"
                    value={inputText}
                    onChange={e => setInputText(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={isLoading ? 'Waiting for a reply…' : 'Type the reply you feel like sending…'}
                    disabled={isLoading}
                    className="flex-1 bg-gray-50 border border-gray-200 rounded-full px-5 py-3 text-sm text-foreground placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage disabled:opacity-50 transition-all"
                  />
                  <button aria-label="Send message"
                    onClick={handleSend}
                    disabled={!inputText.trim() || isLoading}
                    className="w-11 h-11 bg-cg-sage hover:bg-cg-sage-dark text-white rounded-full flex items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed flex-shrink-0"
                  >
                    <Send className="w-5 h-5" />
                  </button>
                </div>

                {ariaEnabled && (
                  <p className="text-xs text-gray-400 mt-2 flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    ARIA is on. It reviews your reply before it sends.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Generate Report Button */}
        {messages.length >= 4 && !showReport && (
          <div className="text-center mt-8">
            <button
              onClick={() => setShowReport(true)}
              className="inline-flex items-center gap-2 bg-cg-slate hover:bg-foreground text-white font-semibold rounded-full px-8 py-4 transition-all hover:scale-105 shadow-lg"
            >
              <BarChart3 className="w-5 h-5" />
              See a summary of this conversation
            </button>
          </div>
        )}
      </section>

      {/* ======================== IN THE APP SECTION ======================== */}
      <section className="pb-16 lg:pb-24">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-10">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              What happens <span className="text-cg-sage">in the app</span>
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto leading-relaxed">
              In CommonGround, ARIA reviews every message between you and the other parent before it sends.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                icon: CheckCircle2,
                title: 'You decide what sends',
                desc: 'ARIA suggests calmer wording. You can use it, edit it, or send your own words.',
              },
              {
                icon: Shield,
                title: 'Threats are blocked',
                desc: 'A message with a threat can’t be sent. The sender sees why and can rewrite it.',
              },
              {
                icon: Scale,
                title: 'A record no one can delete',
                desc: 'Every message is timestamped and kept. Export it as a PDF with a SHA-256 integrity check.',
              },
            ].map((card, i) => (
              <div key={i} className="bg-white rounded-2xl border border-cg-sand-dark p-6 hover:shadow-md transition-shadow">
                <div className="w-12 h-12 bg-cg-sage/10 rounded-xl flex items-center justify-center mb-4">
                  <card.icon className="w-6 h-6 text-cg-sage" />
                </div>
                <h3 className="font-semibold text-foreground mb-2">{card.title}</h3>
                <p className="text-sm text-gray-500 leading-relaxed">{card.desc}</p>
              </div>
            ))}
          </div>

          {/* Mid-page CTA */}
          <div className="mt-12 text-center">
            <Link
              href="/early-access"
              className="group inline-flex items-center gap-2 bg-cg-sage hover:bg-cg-sage-dark text-white font-semibold rounded-full px-8 py-4 text-lg transition-all hover:-translate-y-0.5 shadow-lg"
            >
              Get early access
              <ArrowRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
            </Link>
            <p className="mt-4 text-sm text-gray-500">{RISK_REVERSAL}</p>
          </div>
        </div>
      </section>

      {/* ======================== REPORT SECTION ======================== */}
      {showReport && (
        <section className="max-w-6xl mx-auto px-6 pb-16">
          <div className="bg-white rounded-3xl shadow-xl border border-cg-sand-dark overflow-hidden">
            {/* Report Header */}
            <div className="bg-gradient-to-r from-foreground to-cg-slate text-white px-8 py-6 surface-dark">
              <div className="flex items-center gap-3 mb-2">
                <BarChart3 className="w-6 h-6" />
                <h2
                  className="text-2xl font-bold"
                  style={{ fontFamily: 'var(--font-serif)' }}
                >
                  Conversation summary
                </h2>
              </div>
              <p className="text-white/70 text-sm">
                Your demo conversation — {SCENARIOS.find(s => s.key === scenario)?.label}
              </p>
            </div>

            <div className="p-8">
              {/* Stats Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10">
                {[
                  { label: 'Messages', value: totalMessages, color: 'var(--cg-slate)' },
                  { label: 'ARIA suggestions', value: totalInterventions, color: 'var(--cg-amber)' },
                  { label: 'Suggestions used', value: acceptedInterventions, color: 'var(--cg-sage)' },
                  { label: 'Accept rate', value: `${acceptanceRate}%`, color: acceptanceRate >= 50 ? 'var(--cg-sage)' : 'var(--cg-error)' },
                ].map((stat, i) => (
                  <div key={i} className="bg-gray-50 rounded-2xl p-5 text-center">
                    <p className="text-3xl font-bold mb-1" style={{ color: stat.color }}>
                      {stat.value}
                    </p>
                    <p className="text-xs text-gray-500 font-medium">{stat.label}</p>
                  </div>
                ))}
              </div>

              {/* Category Breakdown Chart */}
              {chartData.length > 0 && (
                <div className="mb-10">
                  <h3 className="font-semibold text-foreground mb-4">What ARIA noticed</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} layout="vertical" margin={{ left: 120, right: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                        <YAxis type="category" dataKey="category" tick={{ fontSize: 12, fill: '#374151' }} width={110} />
                        <Tooltip />
                        <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                          {chartData.map((entry, i) => (
                            <Cell key={i} fill={entry.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Toxicity Timeline */}
              {scoreTimeline.length > 1 && (
                <div className="mb-10">
                  <h3 className="font-semibold text-foreground mb-4">The other parent&apos;s tone over time (higher means more heated)</h3>
                  <div className="h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={scoreTimeline}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                        <XAxis dataKey="message" tick={{ fontSize: 12 }} label={{ value: 'Message #', position: 'bottom', fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} domain={[0, 100]} label={{ value: 'Heat %', angle: -90, position: 'insideLeft', fontSize: 12 }} />
                        <Tooltip formatter={(value) => [`${value}%`, 'Heat']} />
                        <Line type="monotone" dataKey="score" stroke="var(--cg-error)" strokeWidth={2} dot={{ fill: 'var(--cg-error)', r: 4 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Sample Before/After */}
              {interventions.length > 0 && (
                <div className="mb-10">
                  <h3 className="font-semibold text-foreground mb-4">Before and after</h3>
                  <div className="space-y-4">
                    {interventions.slice(0, 3).map((intervention, i) => (
                      <div key={i} className="grid md:grid-cols-2 gap-3">
                        <div className="bg-cg-error-subtle border border-cg-error/20 rounded-xl px-4 py-3">
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <X className="w-3.5 h-3.5 text-cg-error" />
                            <span className="text-xs text-cg-error font-medium">Original</span>
                          </div>
                          <p className="text-sm text-cg-error">{intervention.original}</p>
                        </div>
                        <div className="bg-cg-sage/5 border border-cg-sage/20 rounded-xl px-4 py-3">
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-cg-sage" />
                            <span className="text-xs text-cg-sage font-medium">
                              {intervention.accepted ? 'Accepted' : 'Suggested'}
                            </span>
                          </div>
                          <p className="text-sm text-foreground">{intervention.suggestion}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CTA with Early Adopter Form */}
              <div className="bg-gradient-to-b from-cg-amber/5 to-transparent rounded-2xl border border-cg-amber/20 p-8">
                <div className="text-center mb-6">
                  <Sparkles className="w-8 h-8 text-cg-amber mx-auto mb-3" />
                  <h3
                    className="text-xl sm:text-2xl text-foreground mb-2"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    Want this on your <span className="text-cg-sage">real messages</span>?
                  </h3>
                  <p className="text-gray-600 max-w-lg mx-auto">
                    Join early access free. No card needed.
                  </p>
                </div>
                <div className="max-w-md mx-auto">
                  <EarlyAdopterForm source="aria_demo" />
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ======================== BOTTOM CTA SECTION ======================== */}
      <section className="pb-16 lg:pb-24">
        <div className="max-w-5xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-start">
            {/* Left: Benefits */}
            <div>
              <h2
                className="text-2xl sm:text-3xl text-foreground mb-4"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Make the next reply{' '}
                <span className="text-cg-sage">a calmer one</span>
              </h2>
              <p className="text-gray-600 mb-8 leading-relaxed">
                ARIA comes with a schedule built from your court order, shared expenses and
                organized records you can export. Join early access free.
              </p>

              <div className="space-y-4">
                {[
                  'Message coaching with ARIA',
                  'Schedule from your court order',
                  'Shared expenses, approved first',
                  'Record exports',
                  'KidSpace for your kids, on Plus',
                  'No card to join',
                ].map((feature, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-5 h-5 rounded-full bg-cg-sage/10 flex items-center justify-center flex-shrink-0">
                      <Check className="w-3 h-3 text-cg-sage" />
                    </div>
                    <span className="text-sm text-gray-600">{feature}</span>
                  </div>
                ))}
              </div>

              <p className="mt-8 text-sm text-gray-600 leading-relaxed">
                <span className="font-semibold text-foreground">What if the other parent won&apos;t join?</span>{' '}
                You can start on your own and invite them later.
              </p>
            </div>

            {/* Right: Early Adopter Form */}
            <div className="lg:sticky lg:top-24">
              <EarlyAdopterForm source="aria_demo_bottom" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
