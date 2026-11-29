'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Send, Plus, X, Wand2, Eye, AlertTriangle, Copy, Check,
  RefreshCw, Mail, BarChart3, Trash2, Clock, Users,
  ChevronDown, ChevronUp, Pencil, CheckCircle2, XCircle,
  TrendingUp, Inbox, MousePointerClick,
} from 'lucide-react';
import { adminAPI, type EmailCampaign, type LeadList } from '@/lib/admin-api';
import { sanitizeHtml } from '@/lib/sanitize';

// ══════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════

function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-cg-slate/20 rounded-lg ${className}`} />;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: typeof Mail; bg: string }> = {
  draft: { label: 'Draft', color: 'text-cg-slate-muted', icon: Pencil, bg: 'bg-cg-slate-muted/10 border border-cg-slate-muted/20' },
  scheduled: { label: 'Scheduled', color: 'text-blue-400', icon: Clock, bg: 'bg-blue-500/10 border border-blue-500/20' },
  sent: { label: 'Sent', color: 'text-emerald-400', icon: CheckCircle2, bg: 'bg-emerald-500/10 border border-emerald-500/20' },
  failed: { label: 'Failed', color: 'text-red-400', icon: XCircle, bg: 'bg-red-500/10 border border-red-500/20' },
};

const formatDate = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatTime = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

const timeAgo = (iso: string) => {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return formatDate(iso) || '';
};

// ══════════════════════════════════════════════════════════════
// COMPONENT
// ══════════════════════════════════════════════════════════════

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [lists, setLists] = useState<LeadList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'draft' | 'sent' | 'scheduled' | 'failed'>('all');

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createSubject, setCreateSubject] = useState('');
  const [createListId, setCreateListId] = useState('');
  const [creating, setCreating] = useState(false);

  // AI Content
  const [aiCampaignId, setAiCampaignId] = useState<string | null>(null);
  const [aiAudience, setAiAudience] = useState('co-parents');
  const [aiProductFocus, setAiProductFocus] = useState('platform');
  const [aiTone, setAiTone] = useState('professional');
  const [generating, setGenerating] = useState(false);

  // Preview
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewCampaignId, setPreviewCampaignId] = useState<string | null>(null);

  // Expanded card
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Sending
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [confirmSend, setConfirmSend] = useState<string | null>(null);

  // Misc
  const [copied, setCopied] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [c, l] = await Promise.all([
        adminAPI.getCampaigns(),
        adminAPI.getLeadLists(),
      ]);
      setCampaigns(c);
      setLists(l);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t load campaigns. Try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount/refetch; the loader only sets state after its first await
  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => { if (success) { const t = setTimeout(() => setSuccess(null), 4000); return () => clearTimeout(t); } }, [success]);
  useEffect(() => { if (error) { const t = setTimeout(() => setError(null), 6000); return () => clearTimeout(t); } }, [error]);

  const createCampaign = async () => {
    if (!createName.trim() || !createSubject.trim() || !createListId) return;
    try {
      setCreating(true);
      setError(null);
      const campaign = await adminAPI.createCampaign({
        name: createName, lead_list_id: createListId, subject: createSubject,
      });
      setShowCreate(false);
      setCreateName(''); setCreateSubject(''); setCreateListId('');
      setSuccess('Campaign created! Generate AI content to get started.');
      setAiCampaignId(campaign.id);
      await (() => { setLoading(true); setError(null); return fetchData(); })();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t create campaign. Try again.');
    } finally {
      setCreating(false);
    }
  };

  const duplicateCampaign = async (c: EmailCampaign) => {
    try {
      setError(null);
      await adminAPI.createCampaign({
        name: `${c.name} (copy)`, lead_list_id: c.lead_list_id || '', subject: c.subject, html_content: c.html_content || undefined,
      });
      setSuccess('Campaign duplicated');
      await (() => { setLoading(true); setError(null); return fetchData(); })();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t duplicate. Try again.');
    }
  };

  const generateContent = async () => {
    if (!aiCampaignId) return;
    try {
      setGenerating(true);
      setError(null);
      const result = await adminAPI.generateCampaignContent(aiCampaignId, {
        audience: aiAudience, product_focus: aiProductFocus, tone: aiTone,
      });
      setPreviewHtml(result.html_content);
      setPreviewCampaignId(aiCampaignId);
      setAiCampaignId(null);
      setSuccess('Content generated! Review the preview below.');
      await (() => { setLoading(true); setError(null); return fetchData(); })();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t generate content. Try again.');
    } finally {
      setGenerating(false);
    }
  };

  const sendCampaign = async (id: string) => {
    try {
      setSendingId(id);
      setConfirmSend(null);
      setError(null);
      await adminAPI.sendCampaign(id);
      setSuccess('Campaign sent successfully!');
      await (() => { setLoading(true); setError(null); return fetchData(); })();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t send campaign. Try again.');
    } finally {
      setSendingId(null);
    }
  };

  const getListName = (listId: string | null) => {
    if (!listId) return 'No list';
    const list = lists.find(l => l.id === listId);
    return list?.name || listId.slice(0, 8);
  };

  const getListCount = (listId: string | null) => {
    if (!listId) return 0;
    const list = lists.find(l => l.id === listId);
    return list?.lead_count || 0;
  };

  const copyHtml = (html: string, id: string) => {
    navigator.clipboard.writeText(html);
    setCopied(id);
    setTimeout(() => setCopied(null), 2000);
  };

  // Stats
  const totalCampaigns = campaigns.length;
  const draftCount = campaigns.filter(c => c.status === 'draft').length;
  const sentCount = campaigns.filter(c => c.status === 'sent').length;
  const totalRecipients = campaigns.filter(c => c.status === 'sent').reduce((sum, c) => sum + getListCount(c.lead_list_id), 0);
  const avgOpenRate = (() => {
    const withRates = campaigns.filter(c => c.stats_json?.open_rate);
    if (withRates.length === 0) return null;
    return withRates.reduce((sum, c) => sum + (c.stats_json?.open_rate || 0), 0) / withRates.length;
  })();

  const filtered = filter === 'all' ? campaigns : campaigns.filter(c => c.status === filter);

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Mail className="w-6 h-6 text-cg-sage" aria-hidden="true" />
            Campaign Manager
          </h1>
          <p className="text-sm text-muted-foreground mt-1">Create, generate, and send email campaigns to your leads</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Refresh" onClick={() => { setLoading(true); setError(null); fetchData(); }} disabled={loading} className="p-2 rounded-lg bg-cg-slate-deep/60 border border-cg-slate/20 hover:border-cg-sage/30 text-cg-slate-muted hover:text-cg-sage-light transition-colors disabled:opacity-50" title="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          <button onClick={() => setShowCreate(true)} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors shadow-sm shadow-cg-sage/20">
            <Plus className="w-4 h-4" aria-hidden="true" /> New Campaign
          </button>
        </div>
      </div>

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Campaigns', value: totalCampaigns, icon: Mail, color: 'var(--cg-sage)', tooltip: 'All campaigns created' },
          { label: 'Ready to Send', value: draftCount, icon: Pencil, color: 'var(--cg-amber)', tooltip: 'Campaigns in draft status' },
          { label: 'Emails Sent', value: sentCount > 0 ? `${sentCount} (${totalRecipients} recipients)` : '0', icon: Send, color: 'var(--cg-sage-light)', tooltip: 'Campaigns sent and total recipients reached' },
          { label: 'Avg Open Rate', value: avgOpenRate ? `${(avgOpenRate * 100).toFixed(1)}%` : 'No data', icon: MousePointerClick, color: 'var(--cg-slate)', tooltip: 'Average open rate across sent campaigns' },
        ].map(card => (
          <div key={card.label} className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-4 group relative">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${card.color}15` }}>
                <card.icon className="w-4 h-4" style={{ color: card.color }} />
              </div>
              <span className="text-xs text-muted-foreground">{card.label}</span>
            </div>
            <div className="text-xl font-bold text-white">{card.value}</div>
            {/* Tooltip */}
            <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-[#0D1F2B] border border-cg-slate/30 text-cg-slate-muted text-xs px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-10 surface-dark">
              {card.tooltip}
            </div>
          </div>
        ))}
      </div>

      {/* ── Alerts ── */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />
          <p className="text-sm text-red-300 flex-1">{error}</p>
          <button aria-label="Dismiss" onClick={() => setError(null)} className="text-red-400 hover:text-red-300"><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" aria-hidden="true" />
          <p className="text-sm text-emerald-300 flex-1">{success}</p>
          <button aria-label="Dismiss" onClick={() => setSuccess(null)} className="text-emerald-400 hover:text-emerald-300"><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      )}

      {/* ── Create Campaign Modal ── */}
      {showCreate && (
        <div className="bg-cg-slate-deep/60 border border-cg-sage/30 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-base font-semibold text-cg-slate-tint flex items-center gap-2">
              <Plus className="w-5 h-5 text-cg-sage" aria-hidden="true" /> Create New Campaign
            </h3>
            <button aria-label="Close" onClick={() => setShowCreate(false)} className="text-muted-foreground hover:text-cg-slate-tint"><X className="w-5 h-5" aria-hidden="true" /></button>
          </div>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-medium text-cg-slate-muted mb-1.5 block">Campaign Name</label>
              <input aria-label="Campaign Name" value={createName} onChange={e => setCreateName(e.target.value)} placeholder="e.g. Early Adopter Welcome Series" className="w-full px-3 py-2.5 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-cg-sage/50 transition-colors surface-dark" />
            </div>
            <div>
              <label className="text-xs font-medium text-cg-slate-muted mb-1.5 block">Email Subject Line</label>
              <input aria-label="Email Subject Line" value={createSubject} onChange={e => setCreateSubject(e.target.value)} placeholder="e.g. Welcome to CommonGround - Your co-parenting journey starts here" className="w-full px-3 py-2.5 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-cg-sage/50 transition-colors surface-dark" />
            </div>
            <div>
              <label className="text-xs font-medium text-cg-slate-muted mb-1.5 block">Target Lead List</label>
              <select aria-label="Target Lead List" value={createListId} onChange={e => setCreateListId(e.target.value)} className="w-full px-3 py-2.5 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-sm text-cg-slate-tint focus:outline-none focus:border-cg-sage/50 appearance-none cursor-pointer surface-dark">
                <option value="">Select a list...</option>
                {lists.map(l => <option key={l.id} value={l.id}>{l.name} ({l.lead_count} leads)</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg text-sm text-cg-slate-muted hover:text-white transition-colors">Cancel</button>
              <button onClick={createCampaign} disabled={creating || !createName.trim() || !createSubject.trim() || !createListId} className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50 shadow-sm shadow-cg-sage/20">
                {creating ? <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
                {creating ? 'Creating...' : 'Create & Generate Content'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── AI Content Generator ── */}
      {aiCampaignId && (
        <div className="bg-cg-slate-deep/60 border border-cg-sage/30 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-base font-semibold text-cg-sage-light flex items-center gap-2">
              <Wand2 className="w-5 h-5" aria-hidden="true" /> AI Content Generator
            </h3>
            <button aria-label="Close" onClick={() => setAiCampaignId(null)} className="text-muted-foreground hover:text-cg-slate-tint"><X className="w-5 h-5" aria-hidden="true" /></button>
          </div>
          <p className="text-xs text-muted-foreground mb-4">Configure the AI to generate a professionally designed HTML email tailored to your audience.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-medium text-cg-slate-muted mb-1.5 block">Target Audience</label>
              <select aria-label="Target Audience" value={aiAudience} onChange={e => setAiAudience(e.target.value)} className="w-full px-3 py-2.5 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-sm text-cg-slate-tint focus:outline-none focus:border-cg-sage/50 appearance-none cursor-pointer surface-dark">
                <option value="co-parents">Co-Parents</option>
                <option value="family-lawyers">Family Lawyers</option>
                <option value="mediators">Mediators</option>
                <option value="therapists">Therapists</option>
                <option value="general">General</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-cg-slate-muted mb-1.5 block">Product Focus</label>
              <select aria-label="Product Focus" value={aiProductFocus} onChange={e => setAiProductFocus(e.target.value)} className="w-full px-3 py-2.5 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-sm text-cg-slate-tint focus:outline-none focus:border-cg-sage/50 appearance-none cursor-pointer surface-dark">
                <option value="platform">Full Platform</option>
                <option value="aria">ARIA AI Messaging</option>
                <option value="kidcoms">KidSpace</option>
                <option value="agreements">Agreement Builder</option>
                <option value="clearfund">ClearFund Expenses</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-cg-slate-muted mb-1.5 block">Tone</label>
              <select aria-label="Tone" value={aiTone} onChange={e => setAiTone(e.target.value)} className="w-full px-3 py-2.5 bg-cg-slate-deep border border-cg-slate/30 rounded-lg text-sm text-cg-slate-tint focus:outline-none focus:border-cg-sage/50 appearance-none cursor-pointer surface-dark">
                <option value="professional">Professional</option>
                <option value="friendly">Friendly & Warm</option>
                <option value="empathetic">Empathetic</option>
                <option value="urgent">Urgent / Limited Time</option>
              </select>
            </div>
          </div>
          <button onClick={generateContent} disabled={generating} className="mt-4 flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-cg-sage hover:from-cg-sage-light hover:to-cg-sage text-white text-sm font-medium transition-all disabled:opacity-50 shadow-sm shadow-cg-sage/20">
            <Wand2 className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
            {generating ? 'Generating email content...' : 'Generate Email Content'}
          </button>
        </div>
      )}

      {/* ── Email Preview ── */}
      {previewHtml && (
        <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-cg-slate/20">
            <h3 className="text-sm font-semibold text-cg-slate-tint flex items-center gap-2">
              <Eye className="w-4 h-4 text-cg-sage" aria-hidden="true" /> Email Preview
            </h3>
            <div className="flex items-center gap-2">
              {previewCampaignId && (
                <>
                  <button onClick={() => { setAiCampaignId(previewCampaignId); setPreviewHtml(null); }} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cg-slate/20 hover:bg-cg-slate/30 text-cg-slate-muted text-xs font-medium transition-colors">
                    <Wand2 className="w-3 h-3" aria-hidden="true" /> Regenerate
                  </button>
                  <button onClick={() => copyHtml(previewHtml, 'preview')} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cg-slate/20 hover:bg-cg-slate/30 text-cg-slate-muted text-xs font-medium transition-colors">
                    {copied === 'preview' ? <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                    {copied === 'preview' ? 'Copied!' : 'Copy HTML'}
                  </button>
                </>
              )}
              <button aria-label="Close" onClick={() => { setPreviewHtml(null); setPreviewCampaignId(null); }} className="text-muted-foreground hover:text-cg-slate-tint"><X className="w-4 h-4" aria-hidden="true" /></button>
            </div>
          </div>
          <div className="bg-white rounded-b-xl p-6 max-h-[500px] overflow-y-auto">
            <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(previewHtml) }} />
          </div>
        </div>
      )}

      {/* ── Send Confirmation ── */}
      {confirmSend && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-5 flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-amber-500/15 flex items-center justify-center flex-shrink-0">
            <AlertTriangle className="w-5 h-5 text-amber-400" aria-hidden="true" />
          </div>
          <div className="flex-1">
            <p className="text-sm text-amber-200 font-medium">Ready to send?</p>
            <p className="text-xs text-amber-300/70 mt-0.5">
              This will send the email to {getListCount(campaigns.find(c => c.id === confirmSend)?.lead_list_id || null)} recipients in &ldquo;{getListName(campaigns.find(c => c.id === confirmSend)?.lead_list_id || null)}&rdquo;. This cannot be undone.
            </p>
          </div>
          <button onClick={() => sendCampaign(confirmSend)} disabled={sendingId === confirmSend} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium transition-colors disabled:opacity-50">
            {sendingId === confirmSend ? <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
            {sendingId === confirmSend ? 'Sending...' : 'Confirm Send'}
          </button>
          <button onClick={() => setConfirmSend(null)} className="px-3 py-2 rounded-lg text-cg-slate-muted hover:text-white text-sm transition-colors">
            Cancel
          </button>
        </div>
      )}

      {/* ── Filter Tabs ── */}
      <div className="flex items-center gap-1 bg-cg-slate-deep/40 border border-cg-slate/15 rounded-xl p-1">
        {(['all', 'draft', 'sent', 'scheduled', 'failed'] as const).map(f => {
          const count = f === 'all' ? campaigns.length : campaigns.filter(c => c.status === f).length;
          return (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${filter === f ? 'bg-cg-sage/15 text-cg-sage-light' : 'text-muted-foreground hover:text-cg-slate-muted hover:bg-cg-slate/10'}`}>
              <span className="capitalize">{f}</span>
              <span className={`px-1.5 py-0.5 rounded-full text-xs ${filter === f ? 'bg-cg-sage/20' : 'bg-cg-slate/20'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      {/* ── Campaign Cards ── */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 bg-cg-slate-deep/30 border border-cg-slate/15 rounded-xl">
          <div className="w-14 h-14 rounded-2xl bg-cg-sage/10 flex items-center justify-center mb-4">
            <Inbox className="w-7 h-7 text-cg-sage/50" aria-hidden="true" />
          </div>
          <p className="text-muted-foreground text-sm mb-1">
            {filter === 'all' ? 'No campaigns yet' : `No ${filter} campaigns`}
          </p>
          <p className="text-cg-slate-strong text-xs">
            {filter === 'all' ? 'Create your first campaign to start reaching leads.' : 'Try a different filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(c => {
            const status = STATUS_CONFIG[c.status] || STATUS_CONFIG.draft;
            const StatusIcon = status.icon;
            const isExpanded = expandedId === c.id;
            const listCount = getListCount(c.lead_list_id);

            return (
              <div key={c.id} className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden hover:border-cg-slate/40 transition-colors">
                {/* Main row */}
                <div role="button" tabIndex={0} aria-expanded={isExpanded} className="flex items-center gap-4 px-5 py-4 cursor-pointer" onClick={() => setExpandedId(isExpanded ? null : c.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedId(isExpanded ? null : c.id); } }}>
                  {/* Status icon */}
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${status.bg}`}>
                    <StatusIcon className={`w-4 h-4 ${status.color}`} />
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-medium text-white truncate">{c.name}</h3>
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium capitalize ${status.bg} ${status.color}`}>
                        {c.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-xs text-muted-foreground truncate max-w-xs">Subject: {c.subject}</span>
                      <span className="text-xs text-cg-slate-strong">{timeAgo(c.created_at)}</span>
                    </div>
                  </div>

                  {/* Stats */}
                  <div className="hidden md:flex items-center gap-6">
                    <div className="text-center">
                      <div className="text-xs text-muted-foreground">Recipients</div>
                      <div className="text-sm font-medium text-cg-slate-tint">{listCount}</div>
                    </div>
                    {c.stats_json?.open_rate && (
                      <div className="text-center">
                        <div className="text-xs text-muted-foreground">Open Rate</div>
                        <div className="text-sm font-medium text-emerald-400">{(c.stats_json.open_rate * 100).toFixed(1)}%</div>
                      </div>
                    )}
                    {c.sent_at && (
                      <div className="text-center">
                        <div className="text-xs text-muted-foreground">Sent</div>
                        <div className="text-xs font-medium text-cg-slate-muted">{formatDate(c.sent_at)}</div>
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                    {c.html_content && (
                      <button aria-label="Preview email" onClick={() => { setPreviewHtml(c.html_content!); setPreviewCampaignId(c.id); }} className="p-2 rounded-lg hover:bg-cg-slate/20 text-muted-foreground hover:text-cg-slate-tint transition-colors" title="Preview email">
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                    <button aria-label="Generate content" onClick={() => setAiCampaignId(c.id)} className="p-2 rounded-lg hover:bg-cg-sage/10 text-muted-foreground hover:text-cg-sage transition-colors" title="Generate content">
                      <Wand2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button aria-label="Duplicate campaign" onClick={() => duplicateCampaign(c)} className="p-2 rounded-lg hover:bg-cg-slate/20 text-muted-foreground hover:text-cg-slate-muted transition-colors" title="Duplicate">
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    </button>
                    {c.status === 'draft' && c.html_content && (
                      <button onClick={() => setConfirmSend(c.id)} disabled={sendingId === c.id} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-xs font-medium transition-colors disabled:opacity-50 ml-1">
                        <Send className="w-3.5 h-3.5" aria-hidden="true" /> Send
                      </button>
                    )}
                  </div>

                  {/* Expand toggle */}
                  <div className="text-cg-slate-strong">
                    {isExpanded ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
                  </div>
                </div>

                {/* Expanded details */}
                {isExpanded && (
                  <div className="border-t border-cg-slate/20 px-5 py-4 bg-cg-slate-deep/30 space-y-3">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div>
                        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Lead List</span>
                        <p className="text-sm text-cg-slate-tint mt-0.5 flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-cg-sage" aria-hidden="true" />
                          {getListName(c.lead_list_id)} ({listCount})
                        </p>
                      </div>
                      <div>
                        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Created</span>
                        <p className="text-sm text-cg-slate-tint mt-0.5">{formatDate(c.created_at)} {formatTime(c.created_at)}</p>
                      </div>
                      {c.sent_at && (
                        <div>
                          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Sent At</span>
                          <p className="text-sm text-cg-slate-tint mt-0.5">{formatDate(c.sent_at)} {formatTime(c.sent_at)}</p>
                        </div>
                      )}
                      <div>
                        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Has Content</span>
                        <p className="text-sm mt-0.5">
                          {c.html_content ? (
                            <span className="text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Yes</span>
                          ) : (
                            <span className="text-muted-foreground flex items-center gap-1"><XCircle className="w-3.5 h-3.5" aria-hidden="true" /> No — generate content first</span>
                          )}
                        </p>
                      </div>
                    </div>

                    {c.stats_json && Object.keys(c.stats_json).length > 0 && (
                      <div className="bg-cg-slate-deep/60 border border-cg-slate/15 rounded-lg p-3">
                        <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                          <BarChart3 className="w-3 h-3" aria-hidden="true" /> Campaign Stats
                        </h4>
                        <div className="grid grid-cols-3 gap-3">
                          {c.stats_json.open_rate != null && (
                            <div>
                              <span className="text-xs text-muted-foreground">Open Rate</span>
                              <p className="text-lg font-bold text-emerald-400">{(c.stats_json.open_rate * 100).toFixed(1)}%</p>
                            </div>
                          )}
                          {c.stats_json.click_rate != null && (
                            <div>
                              <span className="text-xs text-muted-foreground">Click Rate</span>
                              <p className="text-lg font-bold text-cg-sage">{(c.stats_json.click_rate * 100).toFixed(1)}%</p>
                            </div>
                          )}
                          {c.stats_json.bounce_rate != null && (
                            <div>
                              <span className="text-xs text-muted-foreground">Bounce Rate</span>
                              <p className="text-lg font-bold text-amber-400">{(c.stats_json.bounce_rate * 100).toFixed(1)}%</p>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Quick actions in expanded view */}
                    <div className="flex items-center gap-2 pt-1">
                      {!c.html_content && (
                        <button onClick={() => setAiCampaignId(c.id)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cg-sage/15 text-cg-sage-light text-xs font-medium hover:bg-cg-sage/25 transition-colors">
                          <Wand2 className="w-3.5 h-3.5" aria-hidden="true" /> Generate Content
                        </button>
                      )}
                      {c.html_content && (
                        <button onClick={() => { setPreviewHtml(c.html_content!); setPreviewCampaignId(c.id); }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cg-slate/15 text-cg-slate-muted text-xs font-medium hover:bg-cg-slate/25 transition-colors">
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Preview
                        </button>
                      )}
                      <button onClick={() => duplicateCampaign(c)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cg-slate/15 text-cg-slate-muted text-xs font-medium hover:bg-cg-slate/25 transition-colors">
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" /> Duplicate
                      </button>
                      {c.status === 'draft' && c.html_content && (
                        <button onClick={() => setConfirmSend(c.id)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cg-sage text-white text-xs font-medium hover:bg-cg-sage-light transition-colors ml-auto">
                          <Send className="w-3.5 h-3.5" aria-hidden="true" /> Send Campaign
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
