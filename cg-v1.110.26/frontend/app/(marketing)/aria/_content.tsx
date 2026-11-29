'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Gift,
  Heart,
  Lock,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  ToggleLeft,
  ToggleRight,
  X,
  Zap,
  AlertTriangle,
  BarChart3,
  Eye,
  EyeOff,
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
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import { fallbackAnalyze, fallbackCoparentReply } from '@/components/marketing/aria-demo-fallback';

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

const SCENARIOS: { key: Scenario; label: string; description: string; icon?: React.ElementType; brandIcon?: BrandIconName; opener: string }[] = [
  { key: 'schedule', label: 'Schedule changes', description: 'Pickups, handoffs, last-minute changes', brandIcon: 'timebridge', opener: "We need to talk about the schedule. You keep messing it up and honestly the kids are done with it. Get it together." },
  { key: 'medical', label: 'Medical decisions', description: 'Doctor visits, meds, insurance', icon: Stethoscope, opener: "I took the kids to the doctor today. I'm making the decisions since you clearly can't be bothered to show up." },
  { key: 'financial', label: 'Money and expenses', description: 'Support, shared costs', brandIcon: 'clearfund', opener: "Where's this month's payment?? You're always late. The kids need things and you can't even handle basic responsibilities." },
  { key: 'holiday', label: 'Holiday plans', description: 'Who gets the kids, vacations', icon: Gift, opener: "I'm keeping the kids for Thanksgiving. They already told me they'd rather be here. Don't make this into a thing." },
  { key: 'communication', label: 'Boundaries', description: 'Response times, contact rules', brandIcon: 'aria', opener: "Stop texting me every 5 minutes. I'll respond when I feel like it. You're not that important." },
  { key: 'new_partner', label: 'A new partner', description: 'Introducing someone new', icon: Heart, opener: "I heard you have someone new around MY kids. We need to talk about that right now. This is not okay." },
];

const CATEGORY_COLORS: Record<string, string> = {
  hostility: '#ef4444', blame: '#f97316', passive_aggressive: '#f59e0b',
  manipulation: '#8b5cf6', dismissive: '#6b7280', threatening: '#dc2626',
  profanity: '#e11d48', custody_weaponization: '#b91c1c', financial_coercion: '#d97706',
  hate_speech: '#7f1d1d', sexual_harassment: '#9f1239', insult: '#ea580c',
  sarcasm: '#a3a3a3', all_caps: '#fbbf24',
};

const CATEGORY_LABELS: Record<string, string> = {
  hostility: 'Hostility', blame: 'Blame & Gaslighting', passive_aggressive: 'Passive Aggressive',
  manipulation: 'Manipulation', dismissive: 'Dismissive', threatening: 'Threatening',
  profanity: 'Profanity', custody_weaponization: 'Custody Weaponization',
  financial_coercion: 'Financial Coercion', hate_speech: 'Hate Speech',
  sexual_harassment: 'Sexual Harassment', insult: 'Insult', sarcasm: 'Sarcasm', all_caps: 'Aggressive Tone',
};

const RISK_REVERSAL = 'Free to join · No card · 30% off paid plans for 3 years';

const beforeAfter = [
  { before: 'You NEVER follow the schedule. The kids are sick of your crap.', after: 'I noticed the last two pickups were different from what we agreed. Can we find a time that works better?' },
  { before: 'This is ALL your fault. You always do this.', after: 'This situation is frustrating. Let\'s focus on what we can do going forward.' },
  { before: 'I guess you just don\'t care about the kids.', after: 'I want to make sure the kids have what they need. Here\'s what I\'m thinking.' },
  { before: 'My lawyer is going to hear about this. You\'re done.', after: 'I\'d like to document this concern. Can we discuss a solution first?' },
];

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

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
  scenario: string,
  conversationHistory: { role: string; text: string }[],
  userMessage: string,
  ariaEnabled: boolean,
): Promise<{ reply: string; aria_analysis: ARIAAnalysis; rewritten_reply: string | null }> {
  const res = await fetch(`${API_URL}/demo/coparent-reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario, conversation_history: conversationHistory, user_message: userMessage, aria_enabled: ariaEnabled }),
  });
  if (!res.ok) throw new Error('Reply generation failed');
  return res.json();
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ARIAContent() {
  // State
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [ariaEnabled, setAriaEnabled] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [interventions, setInterventions] = useState<Intervention[]>([]);
  const [showReport, setShowReport] = useState(false);
  const [pendingIntervention, setPendingIntervention] = useState<{
    analysis: ARIAAnalysis;
    originalText: string;
  } | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);

  const chatContainerRef = useRef<HTMLDivElement>(null);
  const challengeRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [messages]);
  useEffect(() => {
    if (!pendingIntervention && scenario) inputRef.current?.focus({ preventScroll: true });
  }, [pendingIntervention, scenario]);

  const scrollToChallenge = () => challengeRef.current?.scrollIntoView({ behavior: 'smooth' });

  const handleSelectScenario = (s: Scenario) => {
    const sc = SCENARIOS.find(x => x.key === s)!;
    setScenario(s);
    setMessages([]);
    setInterventions([]);
    setShowReport(false);
    setPendingIntervention(null);
    setMessages([{ id: crypto.randomUUID(), role: 'coparent', text: sc.opener, timestamp: new Date() }]);
    setTimeout(() => challengeRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  };

  const sendMessage = useCallback(async (text: string, isRewrite: boolean = false, originalText?: string) => {
    if (!scenario || !text.trim()) return;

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
        result = await getCoparentReply(scenario, history, text, ariaEnabled);
      } catch (err) {
        // Backend unreachable — keep the demo alive with a local simulation.
        console.error('Falling back to offline demo reply:', err);
        result = fallbackCoparentReply(scenario, history, text, ariaEnabled);
        setOfflineMode(true);
      }

      const coparentMsg: ChatMessage = {
        id: crypto.randomUUID(), role: 'coparent',
        text: ariaEnabled && result.rewritten_reply ? result.rewritten_reply : result.reply,
        original: ariaEnabled && result.rewritten_reply ? result.reply : undefined,
        ariaAnalysis: result.aria_analysis,
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, coparentMsg]);

      if (result.aria_analysis.is_flagged && result.rewritten_reply) {
        setInterventions(prev => [...prev, {
          original: result.reply, suggestion: result.rewritten_reply!,
          categories: result.aria_analysis.categories, accepted: ariaEnabled,
          score: result.aria_analysis.toxicity_score,
        }]);
      }
    } finally {
      setIsLoading(false);
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [scenario, messages, ariaEnabled]);

  const handleSend = async () => {
    if (!inputText.trim() || isLoading) return;

    if (ariaEnabled) {
      const history = messages.slice(-6).map(m => ({ role: m.role, text: m.text }));
      let analysis;
      try {
        analysis = await analyzeMessage(inputText, history, true);
      } catch (err) {
        // Backend unreachable — analyze locally so ARIA still catches it.
        console.error('Falling back to offline demo analysis:', err);
        analysis = fallbackAnalyze(inputText, true);
        setOfflineMode(true);
      }
      if (analysis.suggestion) {
        await sendMessage(analysis.suggestion, true, inputText);
        return;
      }
    }

    await sendMessage(inputText);
  };

  const handleAcceptSuggestion = async () => {
    if (!pendingIntervention) return;
    const { analysis, originalText } = pendingIntervention;
    setInterventions(prev => [...prev, {
      original: originalText, suggestion: analysis.suggestion!,
      categories: analysis.categories, accepted: true, score: analysis.toxicity_score,
    }]);
    setPendingIntervention(null);
    await sendMessage(analysis.suggestion!, true, originalText);
  };

  const handleSendOriginal = async () => {
    if (!pendingIntervention) return;
    const { analysis, originalText } = pendingIntervention;
    setInterventions(prev => [...prev, {
      original: originalText, suggestion: analysis.suggestion!,
      categories: analysis.categories, accepted: false, score: analysis.toxicity_score,
    }]);
    setPendingIntervention(null);
    await sendMessage(originalText);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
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
      category: CATEGORY_LABELS[category] || category, count,
      fill: CATEGORY_COLORS[category] || '#6b7280',
    }))
    .sort((a, b) => b.count - a.count);

  const scoreTimeline = messages
    .filter(m => m.ariaAnalysis)
    .map((m, i) => ({ message: i + 1, score: Math.round((m.ariaAnalysis!.toxicity_score) * 100) }));

  // =========================================================================
  // RENDER
  // =========================================================================

  return (
    <div className="min-h-screen bg-background">

      {/* ================================================================= */}
      {/* HERO                                                               */}
      {/* ================================================================= */}
      <section className="relative pt-20 pb-24 lg:pt-28 lg:pb-32 overflow-hidden">
        {/* Mesh-style gradient background */}
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute -top-24 -left-24 w-[500px] h-[500px] rounded-full opacity-[0.07]" style={{ background: 'radial-gradient(circle, var(--cg-sage) 0%, transparent 70%)' }} />
          <div className="absolute top-1/2 -right-32 w-[600px] h-[600px] rounded-full opacity-[0.05]" style={{ background: 'radial-gradient(circle, var(--cg-amber) 0%, transparent 70%)' }} />
          <div className="absolute -bottom-32 left-1/3 w-[400px] h-[400px] rounded-full opacity-[0.04]" style={{ background: 'radial-gradient(circle, var(--cg-slate) 0%, transparent 70%)' }} />
          {/* Subtle grid texture */}
          <div className="absolute inset-0 opacity-[0.015]" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, var(--foreground) 1px, transparent 0)', backgroundSize: '40px 40px' }} />
        </div>

        <div className="relative max-w-4xl mx-auto px-6 text-center">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-5 py-2.5 bg-white rounded-full shadow-sm border border-border mb-8">
            <span className="relative inline-flex h-2 w-2 rounded-full bg-cg-sage" />
            <span className="text-sm font-medium text-foreground">ARIA message coaching</span>
          </div>

          <h1
            className="text-4xl sm:text-5xl lg:text-6xl text-foreground mb-6 leading-[1.08] tracking-tight text-balance"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Tired of every text turning into{' '}
            <span className="relative inline-block">
              a&nbsp;fight?
              <svg className="absolute -bottom-1 left-0 w-full" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0 7 Q25 0, 50 4 Q75 8, 100 2" stroke="var(--cg-amber)" strokeWidth="2.5" fill="none" opacity="0.5" />
              </svg>
            </span>
          </h1>

          <p className="text-lg md:text-xl text-gray-600 max-w-2xl mx-auto leading-relaxed mb-5" style={{ fontFamily: 'var(--font-sans)' }}>
            ARIA reviews every message before it sends &mdash; yours and the other parent&apos;s &mdash; and suggests calmer wording. Threats are blocked, and no message can be deleted.
          </p>

          <p className="text-base text-gray-500 max-w-lg mx-auto mb-10" style={{ fontFamily: 'var(--font-sans)' }}>
            You still choose what you send.
          </p>

          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
            <Link
              href="/early-access"
              className="group inline-flex items-center justify-center gap-2.5 bg-foreground text-white font-semibold px-8 py-4 rounded-full text-lg transition-all duration-300 hover:bg-cg-slate hover:shadow-xl hover:-translate-y-0.5 hover:shadow-foreground/20 surface-dark"
            >
              Get early access
              <ArrowRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
            </Link>
            <button
              type="button"
              onClick={scrollToChallenge}
              className="inline-flex items-center justify-center gap-2 text-foreground font-medium px-6 py-3 rounded-full transition-all duration-200 hover:text-cg-sage"
            >
              Try the ARIA demo
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>

          <p className="mt-5 text-sm text-gray-500" style={{ fontFamily: 'var(--font-sans)' }}>
            {RISK_REVERSAL}
          </p>
        </div>
      </section>

      {/* ================================================================= */}
      {/* PROBLEM                                                            */}
      {/* ================================================================= */}
      <section className="pb-16 lg:pb-24">
        <div className="max-w-5xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl text-foreground mb-10 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Sound familiar?
          </h2>
          <div className="grid md:grid-cols-3 gap-5">
            {[
              'Your stomach drops when your phone buzzes with their name.',
              'You rewrite a reply five times, then send the angry one anyway.',
              'A question about pickup turns into a fight about the past.',
            ].map((line) => (
              <div key={line} className="rounded-2xl p-6 border border-gray-100 bg-white">
                <p className="text-foreground leading-relaxed">{line}</p>
              </div>
            ))}
          </div>
          <p className="mt-10 text-center text-lg text-gray-600 max-w-2xl mx-auto">
            You can&apos;t control what the other parent writes. But every message between you can get a second look before it sends.
          </p>
        </div>
      </section>

      {/* ================================================================= */}
      {/* HOW IT WORKS — 3-step visual flow                                  */}
      {/* ================================================================= */}
      <section className="py-16 lg:py-24 bg-white border-y border-gray-100">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-16">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-4"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              How ARIA works
            </h2>
            <p className="text-gray-500 max-w-xl mx-auto text-lg">Three steps, every time you write.</p>
          </div>

          <div className="grid md:grid-cols-3 gap-0">
            {[
              {
                step: '01',
                title: 'You write what you feel',
                desc: 'Type the reply the way it comes out. No need to filter it first.',
                icon: MessageCircle,
                color: 'var(--cg-error)',
              },
              {
                step: '02',
                title: 'ARIA takes a second look',
                desc: 'Before it sends, ARIA flags blame, insults or sarcasm that could start a fight, and offers a calmer version.',
                icon: Shield,
                color: 'var(--cg-amber)',
              },
              {
                step: '03',
                title: 'You choose what to send',
                desc: 'Use the suggestion, edit it, or send your own words. Messages with threats can’t be sent.',
                icon: CheckCircle2,
                color: 'var(--cg-sage)',
              },
            ].map((item, i) => (
              <div key={item.step} className="relative px-8 py-10 text-center group">
                {/* Connector line */}
                {i < 2 && (
                  <div className="hidden md:block absolute top-1/2 -right-0 w-full h-px bg-gradient-to-r from-transparent via-border to-transparent -translate-y-8 z-0" />
                )}
                <div className="relative z-10">
                  <div className="text-xs font-bold tracking-[0.2em] uppercase mb-4" style={{ color: item.color, fontFamily: 'var(--font-kid-heading)' }}>
                    Step {item.step}
                  </div>
                  <div className="w-16 h-16 mx-auto rounded-2xl flex items-center justify-center mb-5 transition-all duration-300 group-hover:scale-110 group-hover:shadow-lg" style={{ backgroundColor: item.color + '10', boxShadow: `0 0 0 1px ${item.color}15` }}>
                    <item.icon className="w-7 h-7" style={{ color: item.color }} />
                  </div>
                  <h3
                    className="text-lg text-foreground mb-2"
                    style={{ fontFamily: 'var(--font-serif)' }}
                  >
                    {item.title}
                  </h3>
                  <p className="text-sm text-gray-500 leading-relaxed max-w-[260px] mx-auto">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* BEFORE & AFTER                                                     */}
      {/* ================================================================= */}
      <section className="py-16 lg:py-24">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-14">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-3"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Same point. <span className="text-cg-sage">Less heat.</span>
            </h2>
            <p className="text-gray-500 max-w-lg mx-auto">What you might want to send, and the kind of rewrite ARIA suggests.</p>
          </div>

          <div className="grid sm:grid-cols-2 gap-5">
            {beforeAfter.map((item, index) => (
              <div
                key={index}
                className="rounded-2xl overflow-hidden border-2 border-gray-200 bg-white"
              >
                <div className="p-6">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-6 h-6 rounded-full bg-cg-error-subtle flex items-center justify-center">
                      <EyeOff className="w-3 h-3 text-cg-error" />
                    </div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-cg-error">What you want to send</span>
                  </div>
                  <p className="text-foreground font-medium leading-relaxed">&ldquo;{item.before}&rdquo;</p>
                </div>
                <div className="p-6 border-t border-gray-100 bg-cg-sage/5">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-6 h-6 rounded-full bg-cg-sage/10 flex items-center justify-center">
                      <Shield className="w-3 h-3 text-cg-sage" />
                    </div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-cg-sage">What ARIA suggests</span>
                  </div>
                  <p className="text-foreground font-medium leading-relaxed">&ldquo;{item.after}&rdquo;</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* THE CHALLENGE — interactive demo (the centerpiece)                 */}
      {/* ================================================================= */}
      <section ref={challengeRef} className="py-20 lg:py-28 bg-gradient-to-b from-foreground via-foreground to-cg-slate text-white relative overflow-hidden surface-dark">
        {/* Background texture */}
        <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '32px 32px' }} />
        <div className="absolute top-0 right-0 w-[500px] h-[500px] rounded-full bg-cg-sage/5 blur-[120px]" />
        <div className="absolute bottom-0 left-0 w-[400px] h-[400px] rounded-full bg-cg-amber/5 blur-[100px]" />

        <div className="relative max-w-6xl mx-auto px-6">
          {/* Section header */}
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-white/10 rounded-full border border-white/10 mb-6">
              <Zap className="w-4 h-4 text-cg-amber" />
              <span className="text-sm font-medium text-white/90">Try it here</span>
            </div>

            <h2
              className="text-3xl sm:text-4xl lg:text-5xl mb-5"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Try it with the text you&apos;re <span className="text-cg-amber">tempted to send</span>
            </h2>

            <p className="text-lg text-white/70 max-w-2xl mx-auto mb-6" style={{ fontFamily: 'var(--font-sans)' }}>
              Pick a situation and a simulated parent sends the first message. Turn ARIA on, then reply the way you feel like replying.
            </p>

          </div>

          {/* Scenario Picker — horizontal scroll on mobile */}
          <div className="mb-8">
            <p className="text-xs text-white/40 uppercase tracking-wider font-medium mb-4 text-center">Choose a situation to begin</p>
            <div className="flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory md:grid md:grid-cols-3 lg:grid-cols-6 md:overflow-visible scrollbar-hide">
              {SCENARIOS.map(s => {
                const Icon = s.icon;
                const isSelected = scenario === s.key;
                return (
                  <button
                    key={s.key}
                    onClick={() => handleSelectScenario(s.key)}
                    className={`
                      snap-start flex-shrink-0 w-[140px] md:w-auto rounded-xl p-4 text-left transition-all duration-300 border
                      ${isSelected
                        ? 'bg-white/15 border-cg-amber/50 shadow-lg shadow-cg-amber/10'
                        : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                      }
                    `}
                  >
                    {s.brandIcon ? (
                      <BrandIcon name={s.brandIcon} size={20} className={`mb-2 ${isSelected ? '' : 'opacity-40'}`} />
                    ) : Icon ? (
                      <Icon className={`w-5 h-5 mb-2 ${isSelected ? 'text-cg-amber' : 'text-white/40'}`} />
                    ) : null}
                    <h3 className={`font-semibold text-xs mb-0.5 ${isSelected ? 'text-white' : 'text-white/70'}`}>
                      {s.label}
                    </h3>
                    <p className="text-[10px] text-white/40 leading-snug">{s.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chat Interface */}
          {scenario ? (
            <div className="bg-[#0b141a] rounded-2xl lg:rounded-3xl shadow-2xl border border-white/10 overflow-hidden max-w-3xl mx-auto surface-dark">
              {/* Chat Header */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-white/10 rounded-full flex items-center justify-center">
                    <MessageSquare className="w-4 h-4 text-white/60" />
                  </div>
                  <div>
                    <p className="font-medium text-white text-sm">The other parent (simulated)</p>
                    <p className="text-[11px] text-white/40">{SCENARIOS.find(s => s.key === scenario)?.label}</p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-pressed={ariaEnabled}
                    onClick={() => setAriaEnabled(!ariaEnabled)}
                    className={`
                      flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-300
                      ${ariaEnabled
                        ? 'bg-cg-sage/20 text-[#7DDFB8] border border-cg-sage/40 shadow-[0_0_12px_rgba(61,170,138,0.15)]'
                        : 'bg-white/10 text-white/50 border border-white/10'
                      }
                    `}
                  >
                    {ariaEnabled ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
                    ARIA {ariaEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Messages Area */}
              <div ref={chatContainerRef} className="h-[380px] sm:h-[440px] overflow-y-auto px-5 py-4 space-y-3" style={{ background: 'linear-gradient(180deg, rgba(11,20,26,0.95) 0%, rgba(11,20,26,1) 100%)' }}>
                {messages.map(msg => (
                  <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className="max-w-[80%] space-y-1">
                      {msg.original && (
                        <div className={`text-[11px] px-3 py-1.5 rounded-lg mb-0.5 bg-cg-error/15 text-cg-error/80 line-through ${msg.role === 'user' ? 'text-right' : ''}`}>
                          {msg.original}
                        </div>
                      )}
                      <div className={`
                        px-4 py-2.5 rounded-2xl text-sm leading-relaxed
                        ${msg.role === 'user'
                          ? 'bg-[#005c4b] text-white rounded-br-md'
                          : 'bg-white/[0.07] text-white/90 rounded-bl-md border border-white/[0.06]'
                        }
                      `}>
                        {msg.text}
                      </div>
                      {msg.original && (
                        <div className={`flex items-center gap-1 text-[11px] ${msg.role === 'user' ? 'justify-end' : ''}`}>
                          <Shield className="w-2.5 h-2.5 text-cg-sage" />
                          <span className="text-cg-sage">Rewritten by ARIA</span>
                        </div>
                      )}
                      {msg.role === 'coparent' && msg.ariaAnalysis?.is_flagged && !msg.original && !ariaEnabled && (
                        <div className="flex items-center gap-1 text-[11px]">
                          <AlertTriangle className="w-2.5 h-2.5 text-amber-500/70" />
                          <span className="text-amber-500/60">{msg.ariaAnalysis.categories.map(c => CATEGORY_LABELS[c] || c).slice(0, 2).join(', ')}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {isLoading && (
                  <div className="flex justify-start">
                    <div className="bg-white/[0.07] rounded-2xl rounded-bl-md px-4 py-2.5 border border-white/[0.06]">
                      <div className="flex gap-1">
                        <div className="w-1.5 h-1.5 bg-white/30 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                        <div className="w-1.5 h-1.5 bg-white/30 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                        <div className="w-1.5 h-1.5 bg-white/30 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                      </div>
                    </div>
                  </div>
                )}

                {offlineMode && !isLoading && (
                  <div className="flex justify-center">
                    <div className="max-w-[90%] text-center text-[11px] text-white/40 flex items-center gap-1.5 px-3 py-1.5">
                      <Sparkles className="w-3 h-3 text-cg-amber" />
                      Offline preview — showing a simulated ARIA response. The full ARIA runs live inside the app.
                    </div>
                  </div>
                )}
              </div>

              {/* ARIA Intervention Panel */}
              {pendingIntervention && (
                <div className="border-t border-cg-sage/30 bg-cg-sage/[0.08] px-5 py-4">
                  <div className="flex items-start gap-3 mb-3">
                    <div className="w-9 h-9 bg-cg-sage/20 rounded-xl flex items-center justify-center flex-shrink-0">
                      <Shield className="w-4 h-4 text-cg-sage" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-semibold text-white text-sm mb-1">ARIA suggests a calmer way to say this</h4>
                      <p className="text-xs text-white/50 mb-3">{pendingIntervention.analysis.explanation}</p>

                      <div className="flex flex-wrap gap-1.5 mb-3">
                        {pendingIntervention.analysis.categories.slice(0, 3).map(cat => (
                          <span
                            key={cat}
                            className="text-[10px] px-2 py-0.5 rounded-full font-medium"
                            style={{ backgroundColor: (CATEGORY_COLORS[cat] || '#6b7280') + '25', color: CATEGORY_COLORS[cat] || '#9ca3af' }}
                          >
                            {CATEGORY_LABELS[cat] || cat}
                          </span>
                        ))}
                      </div>

                      <div className="space-y-1.5 mb-3">
                        <div className="bg-cg-error/10 rounded-lg px-3 py-2">
                          <p className="text-[10px] text-cg-error font-medium mb-0.5">Your message</p>
                          <p className="text-xs text-cg-error/70">{pendingIntervention.originalText}</p>
                        </div>
                        <div className="bg-white/[0.06] rounded-lg px-3 py-2 border border-cg-sage/20">
                          <p className="text-[10px] text-cg-sage font-medium mb-0.5">ARIA&apos;s suggestion</p>
                          <p className="text-xs text-white/80">{pendingIntervention.analysis.suggestion}</p>
                        </div>
                      </div>

                      <div className="flex gap-2">
                        <button onClick={handleAcceptSuggestion} className="flex items-center gap-1.5 bg-cg-sage hover:bg-cg-sage-dark text-white text-xs font-medium rounded-full px-4 py-2 transition-colors">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Use suggestion
                        </button>
                        <button onClick={handleSendOriginal} className="flex items-center gap-1.5 bg-white/10 hover:bg-white/15 text-white/70 text-xs font-medium rounded-full px-4 py-2 transition-colors">
                          Send my original
                        </button>
                        <button aria-label="Close" onClick={() => setPendingIntervention(null)} className="ml-auto text-white/30 hover:text-white/60 transition-colors">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Input Area */}
              {!pendingIntervention && (
                <div className="border-t border-white/[0.06] px-5 py-3.5" style={{ background: 'rgba(11,20,26,0.8)' }}>
                  <div className="flex items-center gap-2.5">
                    <input
                      ref={inputRef}
                      type="text"
                      value={inputText}
                      onChange={e => setInputText(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={isLoading ? 'Waiting for a reply…' : 'Type the reply you feel like sending…'}
                      disabled={isLoading}
                      className="flex-1 bg-white/[0.06] border border-white/[0.08] rounded-full px-5 py-2.5 text-sm text-white placeholder:text-white/25 focus:outline-none focus:ring-1 focus:ring-cg-sage focus:border-cg-sage/30 disabled:opacity-40 transition-all"
                    />
                    <button aria-label="Send message"
                      onClick={handleSend}
                      disabled={!inputText.trim() || isLoading}
                      className="w-10 h-10 bg-cg-sage hover:bg-cg-sage-dark text-white rounded-full flex items-center justify-center transition-all disabled:opacity-20 disabled:cursor-not-allowed flex-shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                  {ariaEnabled && (
                    <div className="mt-2 px-1 space-y-0.5">
                      <p className="text-[11px] text-white/30 flex items-center gap-1">
                        <Shield className="w-2.5 h-2.5" /> ARIA is on. In this demo it swaps in its suggestion right away.
                      </p>
                      <p className="text-[10px] text-white/40 italic">
                        In the app, you see the suggestion first and decide what to send. The <span className="text-cg-error/70 line-through">crossed-out text</span> shows what you typed.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Empty state — invite to pick a scenario */
            <div className="max-w-md mx-auto text-center py-12">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-5">
                <ChevronDown className="w-7 h-7 text-white/30 animate-bounce" />
              </div>
              <p className="text-white/60 text-sm">Pick a situation above to start</p>
            </div>
          )}

          {/* Report button */}
          {scenario && messages.length >= 4 && !showReport && (
            <div className="max-w-3xl mx-auto mt-6 text-center">
              <button
                type="button"
                onClick={() => setShowReport(true)}
                className="inline-flex items-center gap-2 bg-white/10 hover:bg-white/15 text-white font-medium rounded-full px-6 py-3 transition-all border border-white/10 hover:border-white/20 text-sm"
              >
                <BarChart3 className="w-4 h-4 text-cg-amber" /> See a summary of this conversation
              </button>
            </div>
          )}

          {/* Mid-page CTA */}
          <div className="max-w-3xl mx-auto mt-12 text-center">
            <p className="text-lg text-white/80 mb-5">Want this on the messages you actually get?</p>
            <Link
              href="/early-access"
              className="group inline-flex items-center justify-center gap-2 bg-white text-foreground font-semibold px-8 py-4 rounded-full text-lg transition-all duration-200 hover:bg-cg-sand hover:-translate-y-0.5"
            >
              Get early access
              <ArrowRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
            </Link>
            <p className="mt-4 text-sm text-white/60">{RISK_REVERSAL}</p>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* REPORT                                                             */}
      {/* ================================================================= */}
      {showReport && (
        <section className="max-w-4xl mx-auto px-6 -mt-8 pb-16 relative z-10">
          <div className="bg-white rounded-2xl shadow-xl border border-border overflow-hidden">
            <div className="bg-gradient-to-r from-foreground to-cg-slate text-white px-8 py-6 surface-dark">
              <div className="flex items-center gap-3 mb-1">
                <BarChart3 className="w-5 h-5" />
                <h2 className="text-xl font-bold" style={{ fontFamily: 'var(--font-serif)' }}>Conversation summary</h2>
              </div>
              <p className="text-white/60 text-sm">{SCENARIOS.find(s => s.key === scenario)?.label} — demo conversation</p>
            </div>

            <div className="p-8">
              {/* Stats */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10">
                {[
                  { label: 'Messages', value: totalMessages, color: 'var(--cg-slate)' },
                  { label: 'ARIA suggestions', value: totalInterventions, color: 'var(--cg-amber)' },
                  { label: 'Accepted', value: acceptedInterventions, color: 'var(--cg-sage)' },
                  { label: 'Accept rate', value: `${acceptanceRate}%`, color: acceptanceRate >= 50 ? 'var(--cg-sage)' : 'var(--cg-error)' },
                ].map((stat, i) => (
                  <div key={i} className="bg-gray-50 rounded-xl p-4 text-center">
                    <p className="text-2xl font-bold mb-0.5" style={{ color: stat.color }}>{stat.value}</p>
                    <p className="text-[11px] text-gray-500 font-medium">{stat.label}</p>
                  </div>
                ))}
              </div>

              {/* Category Chart */}
              {chartData.length > 0 && (
                <div className="mb-10">
                  <h3 className="font-semibold text-foreground text-sm mb-4">What ARIA noticed</h3>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} layout="vertical" margin={{ left: 120, right: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                        <YAxis type="category" dataKey="category" tick={{ fontSize: 11, fill: '#374151' }} width={110} />
                        <Tooltip />
                        <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                          {chartData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Toxicity Timeline */}
              {scoreTimeline.length > 1 && (
                <div className="mb-10">
                  <h3 className="font-semibold text-foreground text-sm mb-4">Tone over time (higher means more heated)</h3>
                  <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={scoreTimeline}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                        <XAxis dataKey="message" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} domain={[0, 100]} />
                        <Tooltip formatter={(value) => [`${value}%`, 'Heat']} />
                        <Line type="monotone" dataKey="score" stroke="var(--cg-error)" strokeWidth={2} dot={{ fill: 'var(--cg-error)', r: 3 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Sample Interventions */}
              {interventions.length > 0 && (
                <div className="mb-10">
                  <h3 className="font-semibold text-foreground text-sm mb-4">Before and after</h3>
                  <div className="space-y-3">
                    {interventions.slice(0, 3).map((intervention, i) => (
                      <div key={i} className="grid md:grid-cols-2 gap-3">
                        <div className="bg-cg-error-subtle border border-cg-error/20 rounded-xl px-4 py-3">
                          <div className="flex items-center gap-1.5 mb-1">
                            <X className="w-3 h-3 text-cg-error" />
                            <span className="text-[11px] text-cg-error font-medium">Original</span>
                          </div>
                          <p className="text-sm text-cg-error">{intervention.original}</p>
                        </div>
                        <div className="bg-cg-sage/5 border border-cg-sage/20 rounded-xl px-4 py-3">
                          <div className="flex items-center gap-1.5 mb-1">
                            <CheckCircle2 className="w-3 h-3 text-cg-sage" />
                            <span className="text-[11px] text-cg-sage font-medium">{intervention.accepted ? 'Accepted' : 'Suggested'}</span>
                          </div>
                          <p className="text-sm text-foreground">{intervention.suggestion}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CTA inside report */}
              <div className="bg-gradient-to-b from-cg-amber/5 to-transparent rounded-xl border border-cg-amber/20 p-6">
                <div className="text-center mb-5">
                  <h3 className="text-lg text-foreground mb-1" style={{ fontFamily: 'var(--font-serif)' }}>
                    Want this on your real messages?
                  </h3>
                  <p className="text-sm text-gray-500">Join early access free. Get 30% off paid plans for 3 years.</p>
                </div>
                <div className="max-w-sm mx-auto">
                  <EarlyAdopterForm source="aria_demo_report" />
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* CAPABILITIES — compact feature grid                                */}
      {/* ================================================================= */}
      <section className="py-16 lg:py-24 bg-white border-y border-gray-100">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-14">
            <h2
              className="text-3xl sm:text-4xl text-foreground mb-3"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              What changes when <span className="text-cg-sage">ARIA</span> is in the thread
            </h2>
            <p className="text-gray-500 max-w-xl mx-auto text-lg">
              Fewer messages written in anger. A clear record of the ones that were.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              { icon: Shield, title: 'A pause before you hit send', desc: 'ARIA flags blame, insults and sarcasm before the other parent reads them. You have the final say.', color: 'var(--cg-sage)' },
              { icon: RefreshCw, title: 'Your point, without the edge', desc: 'ARIA suggests a calmer version that keeps what you meant. Use it, edit it, or write your own.', color: 'var(--cg-amber)' },
              { icon: Eye, title: 'Their messages get a second look too', desc: 'When the other parent writes through CommonGround, ARIA reviews their message before it sends.', color: 'var(--cg-slate)' },
              { icon: AlertTriangle, title: 'Threats don’t get through', desc: 'A message with a threat can’t be sent. The sender sees why and can rewrite it.', color: 'var(--cg-sage)' },
              { icon: Lock, title: 'Nothing can be deleted', desc: 'Every message is timestamped, with read receipts. Export it as a PDF with a SHA-256 integrity check.', color: 'var(--cg-amber)' },
              { icon: FileText, title: 'Help with hard proposals', desc: 'Asking for a schedule change? ARIA helps you write it in clear, neutral words about the kids.', color: 'var(--cg-slate)' },
            ].map((cap) => {
              const Icon = cap.icon;
              return (
                <div
                  key={cap.title}
                  className="group rounded-2xl p-6 border border-gray-100 bg-white hover:shadow-md hover:-translate-y-0.5 transition-all duration-300"
                >
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-4 transition-all duration-300" style={{ backgroundColor: cap.color + '10' }}>
                    <Icon className="w-5 h-5" style={{ color: cap.color }} />
                  </div>
                  <h3 className="font-semibold text-foreground text-sm mb-1.5">{cap.title}</h3>
                  <p className="text-sm text-gray-500 leading-relaxed">{cap.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* KIDS + TRUST — side by side                                        */}
      {/* ================================================================= */}
      <section className="py-16 lg:py-24">
        <div className="max-w-5xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-12 items-start">
            {/* Kids */}
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-cg-amber/10 rounded-full mb-5">
                <Heart className="w-3.5 h-3.5 text-cg-amber" />
                <span className="text-xs font-semibold text-cg-amber uppercase tracking-wider">Child first</span>
              </div>
              <h2
                className="text-2xl text-foreground mb-4"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Keep the kids out of the middle
              </h2>
              <p className="text-gray-600 mb-5 leading-relaxed">
                Kids feel it when every message is a fight. KidSpace, the children&apos;s space, gives them calm time with each parent.
              </p>
              <ul className="space-y-3">
                {[
                  'Video calls with each parent and approved family, on a tablet you set up',
                  'Books and videos that are curated and age-filtered, with no open YouTube',
                  'AI-supervised calls when a court or both parents require it',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm">
                    <Check className="w-4 h-4 text-cg-amber mt-0.5 flex-shrink-0" />
                    <span className="text-gray-600">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Trust & Privacy */}
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-cg-sage/5 rounded-full mb-5">
                <Lock className="w-3.5 h-3.5 text-cg-sage" />
                <span className="text-xs font-semibold text-cg-sage uppercase tracking-wider">Privacy first</span>
              </div>
              <h2
                className="text-2xl text-foreground mb-4"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                A coach, not a spy
              </h2>
              <p className="text-gray-600 mb-5 leading-relaxed">
                Here&apos;s what that means for you:
              </p>
              <div className="space-y-3">
                {[
                  { title: 'You’re always in control', desc: 'ARIA suggests and you decide. Nothing sends without you.' },
                  { title: 'Your drafts stay private', desc: 'ARIA’s suggestions to you are never shown to the other parent.' },
                  { title: 'Court-ready records', desc: 'Timestamped, can’t be deleted, and exported with a SHA-256 integrity check.' },
                  { title: 'Never sold', desc: 'Encrypted in transit and at rest. Your family’s data is never sold or used for ads.' },
                ].map((item) => (
                  <div key={item.title} className="flex gap-3">
                    <ShieldCheck className="w-4 h-4 text-cg-sage mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">{item.title}</p>
                      <p className="text-sm text-gray-500">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* OBJECTIONS                                                         */}
      {/* ================================================================= */}
      <section className="py-16 lg:py-20 bg-white border-t border-gray-100">
        <div className="max-w-5xl mx-auto px-6">
          <h2
            className="text-3xl sm:text-4xl text-foreground mb-10 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Before you ask
          </h2>
          <div className="grid md:grid-cols-3 gap-5">
            {[
              { q: 'What if the other parent won’t join?', a: 'Start on your own and invite them later. ARIA reviews their messages once they write to you through CommonGround.' },
              { q: 'Does ARIA change what I write?', a: 'Only if you choose. It suggests; you can use it, edit it, or send your own words. Threats are blocked.' },
              { q: 'Can I use it in court?', a: 'Messages can’t be deleted and export as a PDF with a SHA-256 integrity check. Whether it’s accepted is up to the court.' },
            ].map((item) => (
              <div key={item.q} className="rounded-2xl p-6 border border-gray-100 bg-gray-50/50">
                <h3 className="font-semibold text-foreground mb-2">{item.q}</h3>
                <p className="text-sm text-gray-600 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* BOTTOM CTA                                                         */}
      {/* ================================================================= */}
      <section className="py-20 lg:py-28 bg-gradient-to-br from-foreground to-cg-slate text-white relative overflow-hidden surface-dark">
        <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '32px 32px' }} />
        <div className="absolute top-0 right-0 w-96 h-96 bg-white/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2" />

        <div className="relative max-w-5xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <Heart className="w-8 h-8 mb-5 text-cg-amber" />
              <h2
                className="text-3xl sm:text-4xl lg:text-5xl mb-5"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                Every calm message is a better day for your kids
              </h2>
              <p className="text-lg text-white/70 mb-8 leading-relaxed">
                ARIA is included on the free plan, along with your shared schedule, expenses and court-ready records. Join early access free.
              </p>

              <div className="grid grid-cols-2 gap-3">
                {[
                  'Message coaching with ARIA',
                  'Schedule from your court order',
                  'Shared expenses, approved first',
                  'Court-ready exports',
                  'KidSpace calls for your kids',
                  'No card to join',
                ].map((feature) => (
                  <div key={feature} className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-cg-sage flex-shrink-0" />
                    <span className="text-white/70 text-sm">{feature}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <EarlyAdopterForm source="aria_page_bottom" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
