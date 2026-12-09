'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import {
  FlaskConical, ArrowLeft, RefreshCw, Loader2, CheckCircle2, Copy, Check,
  Plus, Bug, MessageSquare, StickyNote, Users, ClipboardList, Star,
  AlertTriangle, ChevronDown, ChevronRight, Trash2, ExternalLink, Brain,
} from 'lucide-react';
import {
  adminAPI,
  type BugHuntDashboard,
  type BugHuntFamily,
  type BugHuntChecklistItem,
  type BugHuntBugReport,
  type BugHuntFeedback,
  type BugHuntNote,
  type BugHuntTester,
} from '@/lib/admin-api';
import { UserPlus, Mail, XCircle, Scale } from 'lucide-react';

const SEVERITY_COLORS: Record<string, string> = {
  critical: 'bg-red-500/15 text-red-400 border border-red-500/20',
  high: 'bg-orange-500/15 text-orange-400 border border-orange-500/20',
  medium: 'bg-yellow-500/15 text-yellow-400 border border-yellow-500/20',
  low: 'bg-zinc-700/50 text-cg-slate-muted',
};

const STATUS_COLORS: Record<string, string> = {
  draft: 'bg-zinc-700/50 text-cg-slate-muted',
  seeding: 'bg-blue-500/15 text-blue-400 border border-blue-500/20',
  active: 'bg-cg-sage/15 text-cg-sage border border-cg-sage/20',
  completed: 'bg-purple-500/15 text-purple-400 border border-purple-500/20',
  open: 'bg-orange-500/15 text-orange-400',
  confirmed: 'bg-red-500/15 text-red-400',
  fixed: 'bg-cg-sage/15 text-cg-sage',
  wont_fix: 'bg-zinc-700/50 text-zinc-500',
  pending: 'bg-zinc-700/50 text-cg-slate-muted',
  in_progress: 'bg-blue-500/15 text-blue-400',
  blocked: 'bg-red-500/15 text-red-400',
};

const NOTE_TYPE_COLORS: Record<string, string> = {
  observation: 'bg-blue-500/15 text-blue-400',
  blocker: 'bg-red-500/15 text-red-400',
  question: 'bg-yellow-500/15 text-yellow-400',
  resolution: 'bg-cg-sage/15 text-cg-sage',
};

const FEATURE_LABELS: Record<string, string> = {
  exchange: 'Exchange System', messaging: 'Messaging', agreement: 'Agreements',
  custody_tracking: 'Custody Tracking', clearfund: 'ClearFund', general: 'General',
};

const AGREEMENT_BADGE: Record<string, string> = {
  good_faith: 'bg-emerald-500/15 text-emerald-400',
  'co-operative': 'bg-blue-500/15 text-blue-400',
  comprehensive: 'bg-purple-500/15 text-purple-400',
};

const TIER_BADGE: Record<string, string> = {
  web_starter: 'bg-zinc-600/30 text-zinc-400',
  plus: 'bg-amber-500/15 text-amber-400',
  complete: 'bg-rose-500/15 text-rose-400',
};

type Tab = 'overview' | 'accounts' | 'checklist' | 'bugs' | 'feedback' | 'notes';

function MetricCard({ label, value, icon: Icon }: { label: string; value: string | number; icon: React.ElementType }) {
  return (
    <div className="bg-foreground/50 border border-cg-slate/20 rounded-xl p-4">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4 text-cg-sage" aria-hidden="true" />
        <span className="text-xs text-muted-foreground uppercase tracking-wider">{label}</span>
      </div>
      <div className="text-2xl font-bold text-white">{value}</div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* non-HTTPS */ }
  };
  return (
    <button aria-label="Copy" onClick={handleCopy} className="p-1 rounded hover:bg-cg-slate/20 transition-colors" title="Copy">
      {copied ? <Check className="w-3 h-3 text-cg-sage" aria-hidden="true" /> : <Copy className="w-3 h-3 text-muted-foreground" aria-hidden="true" />}
    </button>
  );
}

/** Cached or freshly generated AI cohort overview (fields rendered below). */
interface AIOverview {
  overall_health?: string;
  executive_summary?: string;
  key_findings?: string[];
  bug_patterns?: string[];
  action_items?: { priority: string; action: string; category: string }[];
  tester_engagement?: string;
  error?: string;
}

export default function BugHuntDetailPage() {
  const router = useRouter();
  const params = useParams();
  const cohortId = params.id as string;

  const [data, setData] = useState<BugHuntDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [generating, setGenerating] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [generatingAI, setGeneratingAI] = useState(false);
  const [aiOverview, setAIOverview] = useState<AIOverview | null>(null);

  // Form states
  const [newCheckItem, setNewCheckItem] = useState('');
  const [showBugForm, setShowBugForm] = useState(false);
  const [bugForm, setBugForm] = useState({ title: '', description: '', severity: 'medium', steps_to_reproduce: '', family_id: '' });
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [feedbackForm, setFeedbackForm] = useState({ content: '', category: 'other', rating: 0, feature_area: '' });
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [noteForm, setNoteForm] = useState({ content: '', note_type: 'observation', family_id: '' });
  const [expandedBugs, setExpandedBugs] = useState<Set<string>>(new Set());
  const [assigningFamily, setAssigningFamily] = useState<string | null>(null);
  const [assignForm, setAssignForm] = useState({ tester_name: '', tester_email: '' });

  const fetchData = useCallback(async () => {
    try {
      const d = await adminAPI.getBugHunt(cohortId);
      setData(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We couldn’t load. Try again.');
    } finally {
      setLoading(false);
    }
  }, [cohortId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount/refetch; the loader only sets state after its first await
  useEffect(() => { fetchData(); }, [fetchData]);

  const handleGenerate = async () => {
    try {
      setGenerating(true);
      await adminAPI.generateBugHuntData(cohortId);
      await (() => { setLoading(true); setError(null); return fetchData(); })();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setGenerating(false);
    }
  };

  // Load cached AI overview from summary_json when new data arrives (during render, not in an effect).
  const [overviewFor, setOverviewFor] = useState<typeof data>(null);
  if (data !== overviewFor) {
    setOverviewFor(data);
    if (data?.cohort?.summary_json?.ai_overview) {
      setAIOverview(data.cohort.summary_json.ai_overview);
    }
  }

  const handleGenerateAI = async () => {
    try {
      setGeneratingAI(true);
      const analysis = await adminAPI.generateBugHuntAIOverview(cohortId);
      setAIOverview(analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI analysis failed');
    } finally {
      setGeneratingAI(false);
    }
  };

  const handleComplete = async () => {
    try {
      setCompleting(true);
      await adminAPI.completeBugHunt(cohortId);
      await (() => { setLoading(true); setError(null); return fetchData(); })();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We couldn’t complete. Try again.');
    } finally {
      setCompleting(false);
    }
  };

  const safeAction = async (fn: () => Promise<void>, failMsg = 'Action failed') => {
    try { await fn(); } catch (err) { setError(err instanceof Error ? err.message : failMsg); }
  };

  const handleToggleChecklist = (itemId: string) => safeAction(async () => {
    await adminAPI.toggleBugHuntChecklistItem(cohortId, itemId);
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleAddCheckItem = () => safeAction(async () => {
    if (!newCheckItem.trim()) return;
    await adminAPI.addBugHuntChecklistItem(cohortId, { title: newCheckItem.trim() });
    setNewCheckItem('');
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleDeleteCheckItem = (itemId: string) => safeAction(async () => {
    await adminAPI.deleteBugHuntChecklistItem(cohortId, itemId);
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleSubmitBug = () => safeAction(async () => {
    if (!bugForm.title.trim() || !bugForm.description.trim()) return;
    await adminAPI.addBugHuntBug(cohortId, {
      title: bugForm.title, description: bugForm.description,
      severity: bugForm.severity, steps_to_reproduce: bugForm.steps_to_reproduce || undefined,
      family_id: bugForm.family_id || undefined,
    });
    setBugForm({ title: '', description: '', severity: 'medium', steps_to_reproduce: '', family_id: '' });
    setShowBugForm(false);
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleUpdateBugStatus = (bugId: string, newStatus: string) => safeAction(async () => {
    await adminAPI.updateBugHuntBug(cohortId, bugId, { status: newStatus });
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleSubmitFeedback = () => safeAction(async () => {
    if (!feedbackForm.content.trim()) return;
    await adminAPI.addBugHuntFeedback(cohortId, {
      content: feedbackForm.content, category: feedbackForm.category,
      rating: feedbackForm.rating > 0 ? feedbackForm.rating : undefined,
      feature_area: feedbackForm.feature_area || undefined,
    });
    setFeedbackForm({ content: '', category: 'other', rating: 0, feature_area: '' });
    setShowFeedbackForm(false);
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleSubmitNote = () => safeAction(async () => {
    if (!noteForm.content.trim()) return;
    await adminAPI.addBugHuntNote(cohortId, {
      content: noteForm.content, note_type: noteForm.note_type,
      family_id: noteForm.family_id || undefined,
    });
    setNoteForm({ content: '', note_type: 'observation', family_id: '' });
    setShowNoteForm(false);
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleFamilyStatus = (familyId: string, newStatus: string) => safeAction(async () => {
    await adminAPI.updateBugHuntFamilyStatus(cohortId, familyId, { test_status: newStatus });
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleAssignTester = (familyId: string) => safeAction(async () => {
    if (!assignForm.tester_name.trim() || !assignForm.tester_email.trim()) return;
    await adminAPI.assignBugHuntTester(cohortId, familyId, assignForm);
    setAssigningFamily(null);
    setAssignForm({ tester_name: '', tester_email: '' });
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  }, 'We couldn’t assign tester. Try again.');

  const handleRevokeTester = (testerId: string) => safeAction(async () => {
    await adminAPI.revokeBugHuntTester(cohortId, testerId);
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  const handleResendTester = (testerId: string) => safeAction(async () => {
    await adminAPI.resendBugHuntTesterInvite(cohortId, testerId);
    await (() => { setLoading(true); setError(null); return fetchData(); })();
  });

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-8 h-8 text-cg-sage animate-spin" aria-hidden="true" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="text-center py-20 text-muted-foreground">
        {error || 'Bug hunt not found'}
      </div>
    );
  }

  const { cohort, families, checklist, bug_reports, feedback, notes, testers, stats } = data;
  const checklistProgress = stats.checklist_total > 0
    ? Math.round((stats.checklist_completed / stats.checklist_total) * 100)
    : 0;

  const TABS: { key: Tab; label: string; icon: React.ElementType; count?: number }[] = [
    { key: 'overview', label: 'Overview', icon: FlaskConical },
    { key: 'accounts', label: 'Test Accounts', icon: Users, count: families.length },
    { key: 'checklist', label: 'Checklist', icon: ClipboardList, count: stats.checklist_total },
    { key: 'bugs', label: 'Bug Reports', icon: Bug, count: stats.bugs_total },
    { key: 'feedback', label: 'Feedback', icon: Star, count: stats.feedback_total },
    { key: 'notes', label: 'Notes', icon: StickyNote, count: notes.length },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button aria-label="Back"
            onClick={() => router.push('/superadmin/bug-hunts')}
            className="p-2 rounded-lg hover:bg-cg-slate/20 transition-colors text-cg-slate-muted"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-white">{cohort.name}</h1>
              <span className={`text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${STATUS_COLORS[cohort.status]}`}>
                {cohort.status}
              </span>
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">
              {FEATURE_LABELS[cohort.target_feature] || cohort.target_feature}
              {cohort.started_at && ` \u2022 Started ${new Date(cohort.started_at).toLocaleDateString()}`}
            </p>
          </div>
        </div>
        <button aria-label="Refresh" type="button"
          onClick={() => (() => { setLoading(true); setError(null); return fetchData(); })()}
          className="p-2 rounded-lg hover:bg-cg-slate/20 transition-colors text-cg-slate-muted"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>

      {success && (
        <div className="bg-cg-sage/10 border border-cg-sage/20 rounded-lg p-3 text-cg-sage text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
          {success}
          <button onClick={() => setSuccess(null)} className="ml-auto underline text-xs">dismiss</button>
        </div>
      )}
      {error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-red-400 text-sm">
          {error}
          <button onClick={() => setError(null)} className="ml-2 underline">dismiss</button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-foreground/50 rounded-lg p-1 overflow-x-auto">
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
              tab === t.key ? 'bg-cg-slate/40 text-white' : 'text-muted-foreground hover:text-cg-slate-muted'
            }`}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
            {t.count !== undefined && t.count > 0 && (
              <span className="text-xs bg-cg-slate/30 px-1.5 py-0.5 rounded-full">{t.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* ═══ OVERVIEW TAB ═══ */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard label="Families" value={stats.families_total} icon={Users} />
            <MetricCard label="Bugs Found" value={stats.bugs_total} icon={Bug} />
            <MetricCard label="Checklist" value={`${checklistProgress}%`} icon={CheckCircle2} />
            <MetricCard label="Feedback" value={stats.feedback_total} icon={MessageSquare} />
          </div>

          {/* Actions */}
          {cohort.status === 'draft' && (
            <div className="bg-foreground/50 border border-cg-slate/20 rounded-xl p-6 text-center">
              <FlaskConical className="w-10 h-10 text-cg-sage mx-auto mb-3" aria-hidden="true" />
              <h3 className="text-lg font-medium text-white mb-2">Ready to generate test data?</h3>
              <p className="text-sm text-muted-foreground mb-4">
                This will create {cohort.family_count} test families with accounts and seed data for {FEATURE_LABELS[cohort.target_feature]?.toLowerCase() || 'general'} testing.
              </p>
              <button
                onClick={handleGenerate}
                disabled={generating}
                className="px-6 py-2.5 bg-cg-sage text-white rounded-lg hover:bg-cg-sage/80 transition-colors text-sm font-medium disabled:opacity-50"
              >
                {generating ? (
                  <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Generating...</span>
                ) : (
                  'Generate Test Data'
                )}
              </button>
            </div>
          )}

          {cohort.status === 'active' && (
            <div className="flex justify-end">
              <button
                onClick={handleComplete}
                disabled={completing}
                className="px-4 py-2 bg-purple-500/20 text-purple-400 border border-purple-500/30 rounded-lg hover:bg-purple-500/30 transition-colors text-sm font-medium disabled:opacity-50"
              >
                {completing ? 'Completing...' : 'Complete Bug Hunt'}
              </button>
            </div>
          )}

          {/* Summary (when completed) */}
          {cohort.status === 'completed' && cohort.summary_json && (
            <div className="bg-foreground/50 border border-purple-500/20 rounded-xl p-5">
              <h3 className="text-sm font-medium text-purple-400 uppercase tracking-wider mb-3">Summary</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div><span className="text-muted-foreground">Families Tested:</span> <span className="text-white ml-1">{cohort.summary_json.families_completed}/{cohort.summary_json.families_tested}</span></div>
                <div><span className="text-muted-foreground">Checklist:</span> <span className="text-white ml-1">{cohort.summary_json.checklist_completed}</span></div>
                <div><span className="text-muted-foreground">Bugs Found:</span> <span className="text-white ml-1">{cohort.summary_json.bugs_found}</span></div>
                <div><span className="text-muted-foreground">Duration:</span> <span className="text-white ml-1">{cohort.summary_json.duration_hours ? `${cohort.summary_json.duration_hours}h` : 'N/A'}</span></div>
              </div>
            </div>
          )}

          {/* Test Instructions */}
          {cohort.test_instructions && (
            <div className="bg-foreground/50 border border-cg-slate/20 rounded-xl p-5">
              <h3 className="text-sm font-medium text-cg-slate-muted uppercase tracking-wider mb-3">Test Instructions</h3>
              <pre className="text-sm text-cg-slate-tint whitespace-pre-wrap font-mono">{cohort.test_instructions}</pre>
            </div>
          )}

          {/* AI Overview */}
          <div className="bg-foreground/50 border border-cg-slate/20 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-medium text-cg-slate-muted uppercase tracking-wider flex items-center gap-2">
                <Brain className="w-4 h-4 text-cg-sage" aria-hidden="true" />
                AI Analysis
              </h3>
              <button
                onClick={handleGenerateAI}
                disabled={generatingAI || stats.bugs_total + stats.feedback_total + stats.checklist_completed === 0}
                className="flex items-center gap-2 px-3 py-1.5 bg-cg-sage/20 text-cg-sage rounded-lg hover:bg-cg-sage/30 transition-colors text-xs font-medium disabled:opacity-50"
              >
                {generatingAI ? <><Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Analyzing...</> : <><Brain className="w-3 h-3" aria-hidden="true" /> {aiOverview ? 'Regenerate' : 'Generate Analysis'}</>}
              </button>
            </div>

            {!aiOverview && !generatingAI && (
              <p className="text-sm text-muted-foreground text-center py-4">Click &quot;Generate Analysis&quot; to get an AI-powered overview of this bug hunt.</p>
            )}

            {aiOverview && !aiOverview.error && (
              <div className="space-y-4">
                {/* Health indicator */}
                <div className="flex items-center gap-2">
                  <div className={`w-2.5 h-2.5 rounded-full ${aiOverview.overall_health === 'healthy' ? 'bg-cg-sage' : aiOverview.overall_health === 'critical' ? 'bg-red-500' : 'bg-yellow-500'}`} />
                  <span className="text-xs uppercase tracking-wider text-cg-slate-muted">{aiOverview.overall_health}</span>
                </div>

                {/* Executive Summary */}
                <p className="text-sm text-cg-slate-tint leading-relaxed">{aiOverview.executive_summary}</p>

                {/* Key Findings */}
                {(aiOverview.key_findings?.length ?? 0) > 0 && aiOverview.key_findings && (
                  <div>
                    <h4 className="text-xs font-medium text-cg-slate-muted uppercase tracking-wider mb-2">Key Findings</h4>
                    <ul className="space-y-1">
                      {aiOverview.key_findings.map((f: string, i: number) => (
                        <li key={i} className="text-sm text-cg-slate-tint flex items-start gap-2">
                          <span className="text-cg-sage mt-1">&#x2022;</span> {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Bug Patterns */}
                {(aiOverview.bug_patterns?.length ?? 0) > 0 && aiOverview.bug_patterns && (
                  <div>
                    <h4 className="text-xs font-medium text-cg-slate-muted uppercase tracking-wider mb-2">Bug Patterns</h4>
                    <ul className="space-y-1">
                      {aiOverview.bug_patterns.map((p: string, i: number) => (
                        <li key={i} className="text-sm text-cg-slate-tint flex items-start gap-2">
                          <Bug className="w-3.5 h-3.5 text-orange-400 mt-0.5 flex-shrink-0" aria-hidden="true" /> {p}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Action Items */}
                {(aiOverview.action_items?.length ?? 0) > 0 && aiOverview.action_items && (
                  <div>
                    <h4 className="text-xs font-medium text-cg-slate-muted uppercase tracking-wider mb-2">Action Items</h4>
                    <div className="space-y-2">
                      {aiOverview.action_items.map((a: { priority: string; action: string; category: string }, i: number) => (
                        <div key={i} className="flex items-start gap-2 bg-cg-slate-deep/50 rounded-lg p-3">
                          <span className={`text-xs font-bold uppercase px-1.5 py-0.5 rounded-full mt-0.5 flex-shrink-0 ${
                            a.priority === 'high' ? 'bg-red-500/15 text-red-400' :
                            a.priority === 'medium' ? 'bg-yellow-500/15 text-yellow-400' :
                            'bg-zinc-700/50 text-cg-slate-muted'
                          }`}>{a.priority}</span>
                          <span className="text-sm text-cg-slate-tint">{a.action}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tester Engagement */}
                {aiOverview.tester_engagement && (
                  <div>
                    <h4 className="text-xs font-medium text-cg-slate-muted uppercase tracking-wider mb-2">Tester Engagement</h4>
                    <p className="text-sm text-cg-slate-tint">{aiOverview.tester_engagement}</p>
                  </div>
                )}

                {cohort.summary_json?.ai_generated_at && (
                  <p className="text-xs text-cg-slate-strong mt-2">Generated {new Date(cohort.summary_json.ai_generated_at).toLocaleString()}</p>
                )}
              </div>
            )}

            {aiOverview?.error && (
              <p className="text-sm text-red-400">{aiOverview.executive_summary}</p>
            )}
          </div>
        </div>
      )}

      {/* ═══ TEST ACCOUNTS TAB ═══ */}
      {tab === 'accounts' && (
        <div className="space-y-4">
          {/* Bulk actions bar */}
          {families.length > 0 && testers.length > 0 && (
            <div className="flex items-center gap-3 bg-foreground/30 rounded-xl px-4 py-3">
              <span className="text-xs text-cg-slate-muted">
                {testers.filter(t => t.first_accessed_at).length}/{testers.length} testers active
                {testers.filter(t => !t.first_accessed_at && t.email_sent_at).length > 0 && (
                  <span className="text-yellow-400/70 ml-2">
                    · {testers.filter(t => !t.first_accessed_at && t.email_sent_at).length} haven&apos;t opened
                  </span>
                )}
              </span>
              <div className="ml-auto flex gap-2">
                <button
                  onClick={async () => {
                    try {
                      setError(null);
                      const result = await adminAPI.sendAllBugHuntInvitations(cohortId);
                      setSuccess(`Sent ${result.sent} invitations (${result.skipped} skipped, ${result.failed} failed)`);
                      setTimeout(() => setSuccess(null), 5000);
                      setLoading(true); setError(null);
                      fetchData();
                    } catch (err: unknown) {
                      setError(err instanceof Error ? err.message : 'We couldn’t send invitations. Try again.');
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-xs font-medium transition-colors"
                >
                  <Mail className="w-3.5 h-3.5" /> Send All Invitations
                </button>
              </div>
            </div>
          )}
          {families.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              No test accounts generated yet. Generate test data from the Overview tab.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-cg-slate/20">
                    <th className="text-left py-3 px-3 text-muted-foreground font-medium text-xs uppercase">Family</th>
                    <th className="text-left py-3 px-3 text-muted-foreground font-medium text-xs uppercase">Config</th>
                    <th className="text-left py-3 px-3 text-muted-foreground font-medium text-xs uppercase">Parent A</th>
                    <th className="text-left py-3 px-3 text-muted-foreground font-medium text-xs uppercase">Parent B</th>
                    <th className="text-left py-3 px-3 text-muted-foreground font-medium text-xs uppercase">Tester</th>
                    <th className="text-left py-3 px-3 text-muted-foreground font-medium text-xs uppercase">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {families.map(f => (
                    <tr key={f.id} className="border-b border-cg-slate/10 hover:bg-foreground/30">
                      <td className="py-3 px-3">
                        <div className="text-white font-medium">{f.parent_a_name.split(' ').slice(1).join(' ') || f.parent_a_name} & {f.parent_b_name.split(' ').slice(1).join(' ') || f.parent_b_name}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{(f.children_names || []).join(', ')}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col gap-1">
                          <span className={`text-xs font-medium px-1.5 py-0.5 rounded w-fit ${AGREEMENT_BADGE[f.agreement_version || ''] || 'bg-zinc-700/50 text-zinc-500'}`}>
                            {f.agreement_version?.replace(/_/g, ' ') || 'N/A'}
                          </span>
                          <span className={`text-xs font-medium px-1.5 py-0.5 rounded w-fit ${TIER_BADGE[f.subscription_tier || ''] || 'bg-zinc-700/50 text-zinc-500'}`}>
                            {f.subscription_tier?.replace(/_/g, ' ') || 'N/A'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1">
                          <span className="text-cg-slate-tint font-mono text-xs">{f.parent_a_email}</span>
                          <CopyButton text={f.parent_a_email} />
                        </div>
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="text-muted-foreground font-mono text-xs">{f.parent_a_password}</span>
                          <CopyButton text={f.parent_a_password} />
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1">
                          <span className="text-cg-slate-tint font-mono text-xs">{f.parent_b_email}</span>
                          <CopyButton text={f.parent_b_email} />
                        </div>
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="text-muted-foreground font-mono text-xs">{f.parent_b_password}</span>
                          <CopyButton text={f.parent_b_password} />
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        {f.tester ? (
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-white text-xs font-medium">{f.tester.tester_name}</span>
                              <span className={`text-xs font-bold uppercase px-1.5 py-0.5 rounded-full ${
                                f.tester.status === 'active' ? 'bg-cg-sage/15 text-cg-sage' :
                                f.tester.status === 'invited' ? 'bg-yellow-500/15 text-yellow-400' :
                                f.tester.status === 'revoked' ? 'bg-red-500/15 text-red-400' :
                                'bg-purple-500/15 text-purple-400'
                              }`}>{f.tester.status}</span>
                            </div>
                            <div className="text-xs text-muted-foreground mt-0.5">{f.tester.tester_email}</div>
                            {/* Activity info */}
                            {f.tester.first_accessed_at ? (
                              <div className="text-xs text-cg-sage mt-0.5">
                                Last active: {new Date(f.tester.last_accessed_at || f.tester.first_accessed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                              </div>
                            ) : f.tester.email_sent_at ? (
                              <div className="text-xs text-yellow-400/70 mt-0.5">
                                Invite sent {new Date(f.tester.email_sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} — not opened yet
                              </div>
                            ) : null}
                            <div className="flex gap-1 mt-1 flex-wrap">
                              {f.tester.access_token && (
                                <CopyButton text={`${window.location.origin}/bug-hunt/test/${f.tester.access_token}`} />
                              )}
                              <button onClick={() => handleResendTester(f.tester!.id)} className="text-xs text-blue-400 hover:underline flex items-center gap-0.5"><Mail className="w-3 h-3" />Resend</button>
                              {f.tester.status === 'invited' && !f.tester.first_accessed_at && (
                                <button onClick={async () => { try { await adminAPI.sendBugHuntReminder(cohortId, f.tester!.id); setSuccess('Reminder sent'); (() => { setLoading(true); setError(null); return fetchData(); })(); } catch { setError('We couldn’t send reminder. Try again.'); } }} className="text-xs text-amber-400 hover:underline flex items-center gap-0.5 ml-1">⏰ Remind</button>
                              )}
                              {f.tester.status !== 'revoked' && (
                                <button onClick={() => handleRevokeTester(f.tester!.id)} className="text-xs text-red-400 hover:underline flex items-center gap-0.5 ml-1"><XCircle className="w-3 h-3" />Revoke</button>
                              )}
                            </div>
                          </div>
                        ) : assigningFamily === f.id ? (
                          <div className="space-y-1">
                            <input type="text" placeholder="Name" value={assignForm.tester_name} onChange={e => setAssignForm({...assignForm, tester_name: e.target.value})}
                              className="w-full px-2 py-1 bg-cg-slate-deep border border-cg-slate/30 rounded text-xs text-white placeholder-cg-slate-strong surface-dark" />
                            <input autoComplete="email" type="email" placeholder="Email" value={assignForm.tester_email} onChange={e => setAssignForm({...assignForm, tester_email: e.target.value})}
                              className="w-full px-2 py-1 bg-cg-slate-deep border border-cg-slate/30 rounded text-xs text-white placeholder-cg-slate-strong surface-dark" />
                            <div className="flex gap-1">
                              <button onClick={() => handleAssignTester(f.id)} className="px-2 py-0.5 bg-cg-sage text-white rounded text-xs">Assign</button>
                              <button onClick={() => { setAssigningFamily(null); setAssignForm({ tester_name: '', tester_email: '' }); }} className="px-2 py-0.5 text-muted-foreground text-xs">Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <button onClick={() => setAssigningFamily(f.id)} className="flex items-center gap-1 text-xs text-cg-sage hover:text-cg-sage-light">
                            <UserPlus className="w-3.5 h-3.5" />Assign
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <select aria-label="Test status"
                          value={f.test_status}
                          onChange={e => handleFamilyStatus(f.id, e.target.value)}
                          className={`text-xs font-bold uppercase tracking-wider px-2 py-1 rounded-full border-0 cursor-pointer bg-transparent ${STATUS_COLORS[f.test_status] || ''}`}
                          style={{ appearance: 'auto' }}
                        >
                          <option value="pending">Pending</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                          <option value="blocked">Blocked</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Seeded professional / firm — log in here to test the pro portal */}
          {data?.cohort?.seed_config?.professional && (() => {
            const pro = data.cohort.seed_config.professional;
            return (
              <div className="mt-6 rounded-lg border border-cg-sage/30 bg-foreground/40 p-4">
                <div className="flex items-center gap-2 mb-1">
                  <Scale className="w-4 h-4 text-cg-sage" />
                  <h4 className="text-white font-semibold text-sm">Professional portal — {pro.firm_name}</h4>
                </div>
                <p className="text-xs text-muted-foreground mb-3">
                  {pro.name} (attorney) has the case for <span className="text-cg-slate-tint">{pro.assigned_family}</span> assigned with full access.
                  Log in below and open the Professional portal to test it.
                  {pro.kidspace_incidents_seeded && (
                    <span className="text-cg-sage"> Includes seeded KidSpace incidents (a flagged child message + a terminated call with a recording) to test the Circle incidents view and recording requests.</span>
                  )}
                  {pro.login_works === false && (
                    <span className="text-yellow-400"> ⚠ Supabase auth wasn&apos;t created for this account — login may not work.</span>
                  )}
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-xs uppercase text-muted-foreground mb-1">Email</div>
                    <div className="flex items-center gap-1">
                      <span className="text-cg-slate-tint font-mono text-xs">{pro.email}</span>
                      <CopyButton text={pro.email ?? ''} />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase text-muted-foreground mb-1">Password</div>
                    <div className="flex items-center gap-1">
                      <span className="text-cg-slate-tint font-mono text-xs">{pro.password}</span>
                      <CopyButton text={pro.password ?? ''} />
                    </div>
                  </div>
                </div>
                {pro.portal_url && (
                  <a
                    href={pro.portal_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 mt-3 text-xs text-cg-sage hover:text-cg-sage-light"
                  >
                    Open Professional portal →
                  </a>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* ═══ CHECKLIST TAB ═══ */}
      {tab === 'checklist' && (
        <div className="space-y-4">
          {/* Progress bar */}
          {stats.checklist_total > 0 && (
            <div className="bg-foreground/50 border border-cg-slate/20 rounded-xl p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-cg-slate-muted">Progress</span>
                <span className="text-sm text-white font-medium">{stats.checklist_completed}/{stats.checklist_total} ({checklistProgress}%)</span>
              </div>
              <div className="w-full h-2 bg-cg-slate/20 rounded-full overflow-hidden">
                <div className="h-full bg-cg-sage rounded-full transition-all" style={{ width: `${checklistProgress}%` }} />
              </div>
            </div>
          )}

          {/* Items */}
          <div className="space-y-1">
            {checklist.map(item => (
              <div key={item.id} className="flex items-start gap-3 bg-foreground/30 hover:bg-foreground/50 rounded-lg p-3 group transition-colors">
                <button
                  onClick={() => handleToggleChecklist(item.id)}
                  className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-all ${
                    item.is_completed
                      ? 'bg-cg-sage border-cg-sage text-white'
                      : 'border-cg-slate-strong hover:border-cg-sage'
                  }`}
                >
                  {item.is_completed && <Check className="w-3 h-3" aria-hidden="true" />}
                </button>
                <div className="flex-1 min-w-0">
                  <div className={`text-sm ${item.is_completed ? 'text-muted-foreground line-through' : 'text-white'}`}>
                    {item.title}
                  </div>
                  {item.description && (
                    <div className="text-xs text-muted-foreground mt-0.5">{item.description}</div>
                  )}
                  {item.completed_at && (
                    <div className="text-xs text-cg-slate-strong mt-1">
                      Completed {new Date(item.completed_at).toLocaleString()}
                      {item.tester_name ? (
                        <span className="ml-1 text-cg-sage">by {item.tester_name}</span>
                      ) : item.completed_by ? (
                        <span className="ml-1 text-cg-slate-muted">by Admin</span>
                      ) : null}
                    </div>
                  )}
                </div>
                <button aria-label="Delete"
                  onClick={() => handleDeleteCheckItem(item.id)}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/10 text-cg-slate-strong hover:text-red-400 transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>

          {/* Add item */}
          <div className="flex gap-2">
            <input aria-label="Add checklist item"
              type="text"
              value={newCheckItem}
              onChange={e => setNewCheckItem(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddCheckItem()}
              placeholder="Add checklist item"
              className="flex-1 px-3 py-2 bg-foreground border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm surface-dark"
            />
            <button aria-label="Add"
              onClick={handleAddCheckItem}
              disabled={!newCheckItem.trim()}
              className="px-3 py-2 bg-cg-sage/20 text-cg-sage rounded-lg hover:bg-cg-sage/30 transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ═══ BUG REPORTS TAB ═══ */}
      {tab === 'bugs' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowBugForm(!showBugForm)}
              className="flex items-center gap-2 px-3 py-1.5 bg-cg-sage/20 text-cg-sage rounded-lg hover:bg-cg-sage/30 transition-colors text-sm"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Report Bug
            </button>
          </div>

          {/* Bug form */}
          {showBugForm && (
            <div className="bg-foreground/50 border border-cg-slate/20 rounded-xl p-4 space-y-3">
              <input aria-label="Bug title"
                type="text"
                value={bugForm.title}
                onChange={e => setBugForm({ ...bugForm, title: e.target.value })}
                placeholder="Bug title"
                className="w-full px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm surface-dark"
              />
              <textarea aria-label="Description"
                value={bugForm.description}
                onChange={e => setBugForm({ ...bugForm, description: e.target.value })}
                placeholder="Description"
                rows={3}
                className="w-full px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm resize-none surface-dark"
              />
              <div className="flex gap-3">
                <select aria-label="Severity"
                  value={bugForm.severity}
                  onChange={e => setBugForm({ ...bugForm, severity: e.target.value })}
                  className="px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white text-sm surface-dark"
                >
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
                {families.length > 0 && (
                  <select aria-label="Family"
                    value={bugForm.family_id}
                    onChange={e => setBugForm({ ...bugForm, family_id: e.target.value })}
                    className="px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white text-sm surface-dark"
                  >
                    <option value="">No family</option>
                    {families.map(f => (
                      <option key={f.id} value={f.id}>{f.parent_a_name} & {f.parent_b_name}</option>
                    ))}
                  </select>
                )}
              </div>
              <textarea aria-label="Steps to reproduce (optional)"
                value={bugForm.steps_to_reproduce}
                onChange={e => setBugForm({ ...bugForm, steps_to_reproduce: e.target.value })}
                placeholder="Steps to reproduce (optional)"
                rows={2}
                className="w-full px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm resize-none font-mono surface-dark"
              />
              <div className="flex gap-2">
                <button onClick={handleSubmitBug} className="px-4 py-2 bg-cg-sage text-white rounded-lg hover:bg-cg-sage/80 text-sm font-medium">Submit Bug</button>
                <button onClick={() => setShowBugForm(false)} className="px-4 py-2 text-cg-slate-muted hover:text-white text-sm">Cancel</button>
              </div>
            </div>
          )}

          {/* Bug list */}
          {bug_reports.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">No bugs reported yet.</div>
          ) : (
            <div className="space-y-2">
              {bug_reports.map(bug => (
                <div key={bug.id} className="bg-foreground/30 border border-cg-slate/10 rounded-lg overflow-hidden">
                  <button
                    onClick={() => setExpandedBugs(prev => {
                      const next = new Set(prev);
                      next.has(bug.id) ? next.delete(bug.id) : next.add(bug.id);
                      return next;
                    })}
                    className="w-full flex items-center gap-3 p-3 text-left hover:bg-foreground/50 transition-colors"
                  >
                    {expandedBugs.has(bug.id) ? <ChevronDown className="w-4 h-4 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />}
                    <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded-full ${SEVERITY_COLORS[bug.severity]}`}>{bug.severity}</span>
                    <span className="text-sm text-white flex-1 truncate">{bug.title}</span>
                    {bug.tester_name && <span className="text-xs text-cg-sage bg-cg-sage/10 px-1.5 py-0.5 rounded">by {bug.tester_name}</span>}
                    <select aria-label="Status"
                      value={bug.status}
                      onChange={e => { e.stopPropagation(); handleUpdateBugStatus(bug.id, e.target.value); }}
                      onClick={e => e.stopPropagation()}
                      className={`text-xs font-bold uppercase px-2 py-0.5 rounded-full border-0 cursor-pointer bg-transparent ${STATUS_COLORS[bug.status] || ''}`}
                    >
                      <option value="open">Open</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="fixed">Fixed</option>
                      <option value="wont_fix">Won't Fix</option>
                    </select>
                    <span className="text-xs text-muted-foreground">{new Date(bug.created_at).toLocaleDateString()}</span>
                  </button>
                  {expandedBugs.has(bug.id) && (
                    <div className="px-11 pb-3 space-y-3">
                      <p className="text-sm text-cg-slate-tint">{bug.description}</p>
                      {bug.steps_to_reproduce && (
                        <div>
                          <span className="text-xs text-muted-foreground font-medium">Steps to Reproduce:</span>
                          <pre className="text-xs text-cg-slate-muted mt-1 whitespace-pre-wrap font-mono">{bug.steps_to_reproduce}</pre>
                        </div>
                      )}
                      {bug.screenshot_urls && bug.screenshot_urls.length > 0 && (
                        <div>
                          <span className="text-xs text-muted-foreground font-medium">Screenshots ({bug.screenshot_urls.length}):</span>
                          <div className="flex flex-wrap gap-2 mt-2">
                            {bug.screenshot_urls.map((url, idx) => (
                              <a
                                key={idx}
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block rounded-lg overflow-hidden border border-cg-slate/30 hover:border-cg-sage/50 transition-colors"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={url}
                                  alt={`Screenshot ${idx + 1} for ${bug.title}`}
                                  className="w-40 h-28 object-cover bg-[#0D1F2D] surface-dark"
                                  loading="lazy"
                                />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ═══ FEEDBACK TAB ═══ */}
      {tab === 'feedback' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            {stats.avg_rating !== null && (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Average Rating:</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map(s => (
                    <Star key={s} className={`w-4 h-4 ${s <= (stats.avg_rating || 0) ? 'text-yellow-400 fill-yellow-400' : 'text-cg-slate-strong'}`} />
                  ))}
                  <span className="text-white font-medium ml-1">{stats.avg_rating}</span>
                </div>
              </div>
            )}
            <button
              onClick={() => setShowFeedbackForm(!showFeedbackForm)}
              className="flex items-center gap-2 px-3 py-1.5 bg-cg-sage/20 text-cg-sage rounded-lg hover:bg-cg-sage/30 transition-colors text-sm"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Feedback
            </button>
          </div>

          {showFeedbackForm && (
            <div className="bg-foreground/50 border border-cg-slate/20 rounded-xl p-4 space-y-3">
              <div className="flex gap-3">
                <select aria-label="Feedback category"
                  value={feedbackForm.category}
                  onChange={e => setFeedbackForm({ ...feedbackForm, category: e.target.value })}
                  className="px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white text-sm surface-dark"
                >
                  <option value="ux">UX</option>
                  <option value="performance">Performance</option>
                  <option value="functionality">Functionality</option>
                  <option value="documentation">Documentation</option>
                  <option value="other">Other</option>
                </select>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map(s => (
                    <button
                      key={s}
                      type="button"
                      aria-label={`${s} star${s === 1 ? '' : 's'}`}
                      aria-pressed={s <= feedbackForm.rating}
                      onClick={() => setFeedbackForm({ ...feedbackForm, rating: feedbackForm.rating === s ? 0 : s })}
                      className="p-2"
                    >
                      <Star className={`w-5 h-5 ${s <= feedbackForm.rating ? 'text-yellow-400 fill-yellow-400' : 'text-cg-slate-strong'}`} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
              <textarea aria-label="Feedback details"
                value={feedbackForm.content}
                onChange={e => setFeedbackForm({ ...feedbackForm, content: e.target.value })}
                placeholder="Feedback details"
                rows={3}
                className="w-full px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm resize-none surface-dark"
              />
              <div className="flex gap-2">
                <button onClick={handleSubmitFeedback} className="px-4 py-2 bg-cg-sage text-white rounded-lg hover:bg-cg-sage/80 text-sm font-medium">Submit</button>
                <button onClick={() => setShowFeedbackForm(false)} className="px-4 py-2 text-cg-slate-muted hover:text-white text-sm">Cancel</button>
              </div>
            </div>
          )}

          {feedback.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">No feedback yet.</div>
          ) : (
            <div className="space-y-3">
              {feedback.map(fb => (
                <div key={fb.id} className="bg-foreground/30 border border-cg-slate/10 rounded-lg p-4">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="text-xs font-bold uppercase px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400">{fb.category}</span>
                    {fb.rating && (
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map(s => (
                          <Star key={s} className={`w-3 h-3 ${s <= fb.rating! ? 'text-yellow-400 fill-yellow-400' : 'text-cg-slate-strong'}`} />
                        ))}
                      </div>
                    )}
                    <span className="text-xs text-muted-foreground ml-auto">{new Date(fb.created_at).toLocaleString()}</span>
                  </div>
                  <p className="text-sm text-cg-slate-tint">{fb.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ═══ NOTES TAB ═══ */}
      {tab === 'notes' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowNoteForm(!showNoteForm)}
              className="flex items-center gap-2 px-3 py-1.5 bg-cg-sage/20 text-cg-sage rounded-lg hover:bg-cg-sage/30 transition-colors text-sm"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Note
            </button>
          </div>

          {showNoteForm && (
            <div className="bg-foreground/50 border border-cg-slate/20 rounded-xl p-4 space-y-3">
              <div className="flex gap-3">
                <select aria-label="Note type"
                  value={noteForm.note_type}
                  onChange={e => setNoteForm({ ...noteForm, note_type: e.target.value })}
                  className="px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white text-sm surface-dark"
                >
                  <option value="observation">Observation</option>
                  <option value="blocker">Blocker</option>
                  <option value="question">Question</option>
                  <option value="resolution">Resolution</option>
                </select>
                {families.length > 0 && (
                  <select aria-label="Family"
                    value={noteForm.family_id}
                    onChange={e => setNoteForm({ ...noteForm, family_id: e.target.value })}
                    className="px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white text-sm surface-dark"
                  >
                    <option value="">Cohort-level</option>
                    {families.map(f => (
                      <option key={f.id} value={f.id}>{f.parent_a_name} & {f.parent_b_name}</option>
                    ))}
                  </select>
                )}
              </div>
              <textarea aria-label="Your observation or note"
                value={noteForm.content}
                onChange={e => setNoteForm({ ...noteForm, content: e.target.value })}
                placeholder="Your observation or note"
                rows={3}
                className="w-full px-3 py-2 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-white placeholder-cg-slate-strong focus:outline-none focus:border-cg-sage/50 text-sm resize-none surface-dark"
              />
              <div className="flex gap-2">
                <button onClick={handleSubmitNote} className="px-4 py-2 bg-cg-sage text-white rounded-lg hover:bg-cg-sage/80 text-sm font-medium">Add Note</button>
                <button onClick={() => setShowNoteForm(false)} className="px-4 py-2 text-cg-slate-muted hover:text-white text-sm">Cancel</button>
              </div>
            </div>
          )}

          {notes.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">No notes yet.</div>
          ) : (
            <div className="space-y-2">
              {notes.map(note => (
                <div key={note.id} className="bg-foreground/30 border border-cg-slate/10 rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded-full ${NOTE_TYPE_COLORS[note.note_type] || NOTE_TYPE_COLORS.observation}`}>
                      {note.note_type}
                    </span>
                    <span className="text-xs text-muted-foreground">{new Date(note.created_at).toLocaleString()}</span>
                  </div>
                  <p className="text-sm text-cg-slate-tint">{note.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
