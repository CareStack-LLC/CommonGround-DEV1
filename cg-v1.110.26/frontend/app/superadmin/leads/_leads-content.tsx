'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  UserPlus, Upload, RefreshCw, Trash2, Plus, X,
  AlertTriangle, ExternalLink, CloudUpload, Search,
  ChevronLeft, ChevronRight, ChevronDown, TrendingUp, Users,
  FileSpreadsheet, BarChart3, ArrowRight, Zap,
  Mail, Globe, Calendar, Megaphone, Share2, Gift, Hash,
  ListFilter, CheckCircle2, XCircle, MoreVertical, Copy, Clock,
} from 'lucide-react';
import { adminAPI, type LeadList, type Lead } from '@/lib/admin-api';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-cg-slate/20 rounded-lg ${className}`} />;
}

type Tab = 'pipeline' | 'lists' | 'import';

const SOURCE_OPTIONS = [
  'newsletter', 'blog', 'contact_form', 'event', 'social', 'paid', 'referral', 'other',
] as const;

const SOURCE_COLORS: Record<string, string> = {
  newsletter: 'bg-violet-500/20 text-cg-sage-light border-violet-500/30',
  blog: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  contact_form: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  event: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  social: 'bg-pink-500/20 text-pink-300 border-pink-500/30',
  paid: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
  referral: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
  other: 'bg-zinc-500/20 text-cg-slate-tint border-zinc-500/30',
};

const SOURCE_ICONS: Record<string, React.ReactNode> = {
  newsletter: <Mail className="w-4 h-4" aria-hidden="true" />,
  blog: <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />,
  contact_form: <Globe className="w-4 h-4" aria-hidden="true" />,
  event: <Calendar className="w-4 h-4" aria-hidden="true" />,
  social: <Share2 className="w-4 h-4" aria-hidden="true" />,
  paid: <Megaphone className="w-4 h-4" aria-hidden="true" />,
  referral: <Gift className="w-4 h-4" aria-hidden="true" />,
  other: <Hash className="w-4 h-4" aria-hidden="true" />,
};

// Sales funnel stages (matches backend admin_leads.py _VALID_STAGES)
const STAGE_OPTIONS = [
  { value: 'new',          label: 'New',          color: 'bg-zinc-500/20 text-cg-slate-tint' },
  { value: 'contacted',    label: 'Contacted',    color: 'bg-sky-500/20 text-sky-300' },
  { value: 'qualified',    label: 'Qualified',    color: 'bg-violet-500/20 text-violet-300' },
  { value: 'negotiation',  label: 'Negotiation',  color: 'bg-amber-500/20 text-amber-300' },
  { value: 'closed_won',   label: 'Closed Won',   color: 'bg-emerald-500/20 text-emerald-300' },
  { value: 'closed_lost',  label: 'Closed Lost',  color: 'bg-red-500/20 text-red-300' },
] as const;

const LOST_REASONS = [
  { value: 'price',         label: 'Price' },
  { value: 'feature_gap',   label: 'Feature Gap' },
  { value: 'competitor',    label: 'Chose Competitor' },
  { value: 'timing',        label: 'Wrong Timing' },
  { value: 'unresponsive',  label: 'Unresponsive' },
  { value: 'other',         label: 'Other' },
] as const;

interface PipelineData {
  funnel: { total: number; contacted: number; responded: number; converted: number };
  by_source: Record<string, number>;
  conversion_rate: number;
  recent_conversions: { email: string; source: string; converted_at: string | null; list_id?: string }[];
  top_lists: { id: string; name: string; lead_count: number; converted: number }[];
}

export default function LeadsContent() {
  const [activeTab, setActiveTab] = useState<Tab>('pipeline');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // --- Pipeline state ---
  const [pipeline, setPipeline] = useState<PipelineData | null>(null);
  const [pipelineLoading, setPipelineLoading] = useState(true);
  const [matching, setMatching] = useState(false);
  const [matchResult, setMatchResult] = useState<{ matched: number; total_unmatched: number } | null>(null);

  // --- Lists state ---
  const [lists, setLists] = useState<LeadList[]>([]);
  const [listsLoading, setListsLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createType, setCreateType] = useState('prospect');
  const [createDesc, setCreateDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [selectedList, setSelectedList] = useState<(LeadList & { leads: Lead[] }) | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);

  // --- Stage change modal state ---
  const [stageLead, setStageLead] = useState<Lead | null>(null);
  const [stageChoice, setStageChoice] = useState<string>('contacted');
  const [lostReason, setLostReason] = useState<string>('price');
  const [stageNote, setStageNote] = useState<string>('');
  const [stageSaving, setStageSaving] = useState(false);

  // --- Inline expandable-row state for the leads table ---
  const [expandedLeadIds, setExpandedLeadIds] = useState<Set<string>>(new Set());
  const toggleLeadExpand = (id: string) => {
    setExpandedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        // single-expand UX (match ExpandableRowsTable default)
        next.clear();
        next.add(id);
      }
      return next;
    });
  };

  const openStageModal = (lead: Lead) => {
    setStageLead(lead);
    setStageChoice(lead.stage || 'contacted');
    setLostReason(lead.lost_reason || 'price');
    setStageNote('');
  };

  const closeStageModal = () => {
    setStageLead(null);
    setStageNote('');
  };

  const submitStageChange = async () => {
    if (!stageLead) return;
    setStageSaving(true);
    try {
      const updated = await adminAPI.updateLeadStage(stageLead.id, {
        stage: stageChoice,
        lost_reason: stageChoice === 'closed_lost' ? lostReason : undefined,
        note: stageNote || undefined,
      });
      // Patch the selectedList in place so the table refreshes without a full reload
      setSelectedList((prev) =>
        prev
          ? {
              ...prev,
              leads: prev.leads.map((l) => (l.id === updated.id ? { ...l, ...updated } : l)),
            }
          : prev,
      );
      setSuccess(
        stageChoice === 'closed_lost'
          ? `Marked ${stageLead.email} as Closed Lost (${lostReason.replace(/_/g, ' ')}).`
          : `Moved ${stageLead.email} to ${stageChoice.replace(/_/g, ' ')}.`,
      );
      closeStageModal();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t update lead stage. Try again.');
    } finally {
      setStageSaving(false);
    }
  };

  // --- Import state ---
  const [importListId, setImportListId] = useState<string>('');
  const [importSource, setImportSource] = useState<string>('newsletter');
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [showAddLead, setShowAddLead] = useState(false);
  const [newLead, setNewLead] = useState({ email: '', first_name: '', last_name: '', company: '', title: '', source: 'newsletter' });
  const [addingLead, setAddingLead] = useState(false);

  // Auto-dismiss success
  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(null), 4000);
      return () => clearTimeout(t);
    }
  }, [success]);

  // --- Pipeline fetch ---
  const fetchPipeline = useCallback(async () => {
    try {
      const data = await adminAPI.getLeadPipeline();
      setPipeline(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t load pipeline data. Try again.');
    } finally {
      setPipelineLoading(false);
    }
  }, []);

  // --- Lists fetch ---
  const fetchLists = useCallback(async () => {
    try {
      setListsLoading(true);
      setError(null);
      const data = await adminAPI.getLeadLists();
      setLists(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t load lead lists. Try again.');
    } finally {
      setListsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount/refetch; the loader only sets state after its first await
    fetchPipeline();
    fetchLists();
  }, [fetchPipeline, fetchLists]);

  // --- Pipeline actions ---
  const handleMatchUsers = async () => {
    try {
      setMatching(true);
      setError(null);
      const result = await adminAPI.matchLeadUsers();
      setMatchResult(result);
      setSuccess(`Matched ${result.matched} leads to users. ${result.total_unmatched} remain unmatched.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t match users. Try again.');
    } finally {
      setMatching(false);
    }
  };

  // --- List actions ---
  const createList = async () => {
    if (!createName.trim()) return;
    try {
      setCreating(true);
      setError(null);
      await adminAPI.createLeadList({ name: createName, lead_type: createType, description: createDesc || undefined });
      setShowCreate(false);
      setCreateName('');
      setCreateDesc('');
      setSuccess('List created successfully');
      await fetchLists();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t create list. Try again.');
    } finally {
      setCreating(false);
    }
  };

  const deleteList = async (id: string) => {
    if (!confirm('Are you sure you want to delete this list?')) return;
    try {
      setError(null);
      await adminAPI.deleteLeadList(id);
      setSuccess('List deleted');
      if (selectedList?.id === id) setSelectedList(null);
      await fetchLists();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t delete list. Try again.');
    }
  };

  const viewList = async (id: string) => {
    try {
      setLoadingDetail(true);
      setError(null);
      const data = await adminAPI.getLeadListDetail(id);
      setSelectedList(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t load list detail. Try again.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const syncToSendGrid = async (listId: string) => {
    try {
      setSyncing(listId);
      setError(null);
      await adminAPI.syncLeadsToSendGrid(listId);
      setSuccess('Synced to SendGrid');
      await fetchLists();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t sync to SendGrid. Try again.');
    } finally {
      setSyncing(null);
    }
  };

  // --- Import actions ---
  const handleImportFile = async (file: File) => {
    if (!importListId) {
      setError('Please select a list first');
      return;
    }
    try {
      setImporting(true);
      setError(null);
      await adminAPI.importLeadsCsv(importListId, file, importSource);
      setSuccess('CSV imported successfully');
      await fetchLists();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t import CSV. Try again.');
    } finally {
      setImporting(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file && file.name.endsWith('.csv')) handleImportFile(file);
    else setError('Please upload a CSV file');
  };

  const addLead = async () => {
    if (!importListId || !newLead.email) {
      setError(!importListId ? 'Please select a list first' : 'Email is required');
      return;
    }
    try {
      setAddingLead(true);
      setError(null);
      await adminAPI.addLead(importListId, { ...newLead, source: newLead.source });
      setNewLead({ email: '', first_name: '', last_name: '', company: '', title: '', source: 'newsletter' });
      setSuccess('Lead added successfully');
      setShowAddLead(false);
      await fetchLists();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t add lead. Try again.');
    } finally {
      setAddingLead(false);
    }
  };

  // --- Detail sub-view (lists tab) ---
  if (selectedList) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <button aria-label="Back to lists" onClick={() => setSelectedList(null)} className="p-1.5 rounded-lg hover:bg-cg-slate/20 transition-colors">
            <ChevronLeft className="w-5 h-5 text-cg-slate-muted" aria-hidden="true" />
          </button>
          <div className="flex-1">
            <h1 className="text-xl font-bold text-white">{selectedList.name}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">{selectedList.lead_count} leads | {selectedList.lead_type}</p>
          </div>
          <button
            onClick={() => { setImportListId(selectedList.id); setShowAddLead(true); }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> Add Lead
          </button>
          <button
            onClick={() => syncToSendGrid(selectedList.id)}
            disabled={syncing === selectedList.id}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            <CloudUpload className={`w-4 h-4 ${syncing === selectedList.id ? 'animate-pulse' : ''}`} /> Sync SendGrid
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-red-300">{error}</p>
          </div>
        )}
        {success && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
            <p className="text-sm text-emerald-300">{success}</p>
          </div>
        )}

        {/* Inline Add Lead Form */}
        {showAddLead && (
          <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-cg-slate-tint">Add Lead</h3>
              <button aria-label="Close" onClick={() => setShowAddLead(false)} className="text-muted-foreground hover:text-cg-slate-tint"><X className="w-4 h-4" aria-hidden="true" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input aria-label="Email" value={newLead.email} onChange={e => setNewLead({ ...newLead, email: e.target.value })} placeholder="Email *" className="col-span-2 px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50" />
              <input aria-label="First name" value={newLead.first_name} onChange={e => setNewLead({ ...newLead, first_name: e.target.value })} placeholder="First name" className="px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50" />
              <input aria-label="Last name" value={newLead.last_name} onChange={e => setNewLead({ ...newLead, last_name: e.target.value })} placeholder="Last name" className="px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50" />
              <input aria-label="Company" value={newLead.company} onChange={e => setNewLead({ ...newLead, company: e.target.value })} placeholder="Company" className="px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50" />
              <input aria-label="Title" value={newLead.title} onChange={e => setNewLead({ ...newLead, title: e.target.value })} placeholder="Title" className="px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50" />
            </div>
            <button onClick={addLead} disabled={addingLead || !newLead.email} className="mt-3 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50">
              {addingLead ? 'Adding...' : 'Add Lead'}
            </button>
          </div>
        )}

        {/* Leads Table */}
        {loadingDetail ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10" />)}
          </div>
        ) : (
          <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-cg-slate/20">
                  <th className="w-8" />
                  <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Email</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden md:table-cell">Name</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden lg:table-cell">Company</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Source</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Stage</th>
                  <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/40">
                {(!selectedList?.leads || selectedList.leads.length === 0) ? (
                  <tr><td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">No leads yet. Import a CSV or add manually.</td></tr>
                ) : selectedList.leads.map(lead => {
                  const stage = lead.stage;
                  const stageMeta = STAGE_OPTIONS.find(s => s.value === stage);
                  const isClosed = stage === 'closed_won' || stage === 'closed_lost';
                  const isOpen = expandedLeadIds.has(lead.id);
                  const stageNotes = (lead.metadata_json as { stage_notes?: unknown } | null | undefined)?.stage_notes as Array<{ at?: string; stage?: string; reason?: string; note?: string; by?: string }> | undefined;
                  return (
                    <React.Fragment key={lead.id}>
                      <tr className={`transition-colors ${isOpen ? 'bg-cg-slate/10' : 'hover:bg-cg-slate/10'}`}>
                        <td className="w-8 px-2 py-3">
                          <button aria-label={isOpen ? 'Collapse lead' : 'Expand lead'} aria-expanded={isOpen}
                            onClick={() => toggleLeadExpand(lead.id)}
                            title={isOpen ? 'Collapse' : 'Expand'}
                            className="p-1 rounded text-cg-slate-muted hover:text-white hover:bg-cg-slate/30 transition-colors"
                          >
                            {isOpen ? <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-white">{lead.email}</td>
                        <td className="px-4 py-3 text-cg-slate-muted hidden md:table-cell">{[lead.first_name, lead.last_name].filter(Boolean).join(' ') || '\u2014'}</td>
                        <td className="px-4 py-3 text-cg-slate-muted hidden lg:table-cell">{lead.company || '\u2014'}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${SOURCE_COLORS[lead.source] || SOURCE_COLORS.other}`}>
                            {lead.source}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {stageMeta ? (
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${stageMeta.color}`}>
                              {stageMeta.label}
                              {stage === 'closed_lost' && lead.lost_reason && (
                                <span className="ml-1 text-xs opacity-75">({lead.lost_reason.replace(/_/g, ' ')})</span>
                              )}
                            </span>
                          ) : (
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                              lead.status === 'active' ? 'bg-emerald-500/15 text-emerald-400' :
                              lead.status === 'bounced' ? 'bg-red-500/15 text-red-400' :
                              'bg-zinc-700/50 text-cg-slate-muted'
                            }`}>
                              {lead.status}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {!isClosed && (
                              <>
                                <button
                                  onClick={() => {
                                    setStageLead(lead);
                                    setStageChoice('closed_won');
                                    setStageNote('');
                                  }}
                                  title="Mark as Closed Won"
                                  className="p-1.5 rounded text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                                >
                                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                                <button aria-label="Mark as closed lost"
                                  onClick={() => {
                                    setStageLead(lead);
                                    setStageChoice('closed_lost');
                                    setLostReason(lead.lost_reason || 'price');
                                    setStageNote('');
                                  }}
                                  title="Mark as Closed Lost"
                                  className="p-1.5 rounded text-red-300 hover:bg-red-500/20 transition-colors"
                                >
                                  <XCircle className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </>
                            )}
                            <button aria-label="Change stage"
                              onClick={() => openStageModal(lead)}
                              title="Change stage"
                              className="p-1.5 rounded text-cg-slate-muted hover:bg-cg-slate/30 hover:text-white transition-colors"
                            >
                              <MoreVertical className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-cg-ink/40 border-t border-cg-slate/10">
                          <td colSpan={7} className="px-6 py-4">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                              <div>
                                <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Attribution</div>
                                <div className="space-y-1 text-cg-slate-tint">
                                  <div><span className="text-muted-foreground">utm_source:</span> <span className="font-mono">{lead.utm_source || '\u2014'}</span></div>
                                  <div><span className="text-muted-foreground">utm_medium:</span> <span className="font-mono">{lead.utm_medium || '\u2014'}</span></div>
                                  <div><span className="text-muted-foreground">utm_campaign:</span> <span className="font-mono">{lead.utm_campaign || '\u2014'}</span></div>
                                </div>
                              </div>
                              <div>
                                <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Timeline</div>
                                <div className="space-y-1 text-cg-slate-tint">
                                  <div><span className="text-muted-foreground">Created:</span> {lead.created_at ? new Date(lead.created_at).toLocaleString() : '\u2014'}</div>
                                  <div><span className="text-muted-foreground">Converted:</span> {lead.converted_at ? new Date(lead.converted_at).toLocaleString() : '\u2014'}</div>
                                  <div><span className="text-muted-foreground">Closed:</span> {lead.closed_at ? new Date(lead.closed_at).toLocaleString() : '\u2014'}</div>
                                </div>
                              </div>
                              <div>
                                <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Identifiers</div>
                                <div className="space-y-1 text-cg-slate-tint">
                                  <div className="flex items-center gap-2">
                                    <span className="text-muted-foreground">id:</span>
                                    <span className="font-mono truncate">{lead.id}</span>
                                    <button aria-label="Copy lead ID"
                                      onClick={() => {
                                        navigator.clipboard.writeText(lead.id);
                                        setSuccess('Lead id copied');
                                      }}
                                      title="Copy lead id"
                                      className="p-0.5 rounded text-cg-slate-muted hover:text-white hover:bg-cg-slate/30 transition-colors"
                                    >
                                      <Copy className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                  </div>
                                  {lead.converted_user_id && (
                                    <div><span className="text-muted-foreground">user_id:</span> <span className="font-mono truncate">{lead.converted_user_id}</span></div>
                                  )}
                                </div>
                              </div>
                            </div>
                            {stageNotes && stageNotes.length > 0 && (
                              <div className="mt-4 pt-3 border-t border-cg-slate/15">
                                <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1">
                                  <Clock className="w-3 h-3" aria-hidden="true" /> Stage history
                                </div>
                                <div className="space-y-1">
                                  {stageNotes.map((n, i) => (
                                    <div key={i} className="text-xs text-cg-slate-tint flex items-start gap-2">
                                      <span className="text-muted-foreground whitespace-nowrap">{n.at ? new Date(n.at).toLocaleDateString() : '\u2014'}</span>
                                      <span className="capitalize text-cg-slate-muted">{(n.stage || '').replace(/_/g, ' ')}</span>
                                      {n.reason && <span className="text-amber-300/80">({n.reason.replace(/_/g, ' ')})</span>}
                                      {n.note && <span className="text-cg-slate-tint">— {n.note}</span>}
                                      {n.by && <span className="text-muted-foreground ml-auto text-xs">by {n.by}</span>}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Stage change modal — shared between "Close Won", "Close Lost", and "More" */}
        {stageLead && (
          <Dialog open onOpenChange={(open) => { if (!open) closeStageModal(); }}>
<DialogContent className="bg-cg-ink border border-cg-slate/30 rounded-xl p-6 w-full max-w-md shadow-sm surface-dark">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <DialogTitle className="text-base font-semibold text-white">Update Lead Stage</DialogTitle>
                  <DialogDescription className="text-xs text-cg-slate-muted mt-0.5 truncate max-w-[280px]">{stageLead.email}</DialogDescription>
                </div>
                
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-cg-slate-muted mb-2">Stage</label>
                  <div className="grid grid-cols-2 gap-2">
                    {STAGE_OPTIONS.map((s) => (
                      <button
                        key={s.value}
                        onClick={() => setStageChoice(s.value)}
                        className={`px-3 py-2 rounded text-xs font-medium text-left transition-colors border ${
                          stageChoice === s.value
                            ? 'border-cg-sage bg-cg-sage/15 text-white'
                            : 'border-cg-slate/20 text-cg-slate-muted hover:text-white hover:border-cg-slate/50'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                {stageChoice === 'closed_lost' && (
                  <div>
                    <label className="block text-xs font-medium text-cg-slate-muted mb-2">
                      Lost Reason <span className="text-red-400">*</span>
                    </label>
                    <select aria-label="Reason the lead was lost"
                      value={lostReason}
                      onChange={(e) => setLostReason(e.target.value)}
                      className="w-full bg-cg-slate-deep/80 border border-cg-slate/30 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cg-sage"
                    >
                      {LOST_REASONS.map((r) => (
                        <option key={r.value} value={r.value}>{r.label}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-cg-slate-muted mb-2">
                    Note (optional)
                  </label>
                  <textarea aria-label="Note (optional)"
                    value={stageNote}
                    onChange={(e) => setStageNote(e.target.value)}
                    placeholder="Context for this stage change — stored in the audit trail"
                    rows={2}
                    className="w-full bg-cg-slate-deep/80 border border-cg-slate/30 rounded px-3 py-2 text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-cg-sage resize-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 mt-6">
                <button
                  onClick={closeStageModal}
                  disabled={stageSaving}
                  className="px-4 py-2 rounded text-sm font-medium text-cg-slate-muted hover:text-white transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={submitStageChange}
                  disabled={stageSaving || (stageChoice === 'closed_lost' && !lostReason)}
                  className="px-4 py-2 rounded bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {stageSaving && <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  Save Stage
                </button>
              </div>
            </DialogContent>
</Dialog>
        )}
      </div>
    );
  }

  // --- Main tabbed view ---
  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: 'pipeline', label: 'Pipeline', icon: <BarChart3 className="w-4 h-4" aria-hidden="true" /> },
    { key: 'lists', label: 'Lead Lists', icon: <ListFilter className="w-4 h-4" aria-hidden="true" /> },
    { key: 'import', label: 'Import', icon: <Upload className="w-4 h-4" aria-hidden="true" /> },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">Lead Generator</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{lists.length} lead lists</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex bg-zinc-900/80 border border-cg-slate/20 rounded-lg p-0.5">
        {tabs.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              activeTab === tab.key
                ? 'bg-cg-sage text-white'
                : 'text-cg-slate-muted hover:text-white'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Alerts */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />
          <p className="text-sm text-red-300">{error}</p>
          <button aria-label="Dismiss" onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-300"><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 flex items-center justify-between">
          <p className="text-sm text-emerald-300">{success}</p>
          <button aria-label="Dismiss" onClick={() => setSuccess(null)} className="text-emerald-400 hover:text-emerald-300"><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      )}

      {/* ===================== TAB 1: PIPELINE ===================== */}
      {activeTab === 'pipeline' && (
        <div className="space-y-6">
          {pipelineLoading ? (
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-4">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
              </div>
              <Skeleton className="h-48" />
              <Skeleton className="h-48" />
            </div>
          ) : (
            <>
              {/* Funnel Visualization */}
              <div>
                <h2 className="text-sm font-semibold text-cg-slate-muted uppercase tracking-wider mb-3">Conversion Funnel</h2>
                <div className="flex items-center gap-2">
                  {[
                    { label: 'Total', value: pipeline?.funnel?.total ?? 0, color: 'from-violet-500/20 to-violet-600/10 border-violet-500/30' },
                    { label: 'Contacted', value: pipeline?.funnel?.contacted ?? 0, color: 'from-blue-500/20 to-blue-600/10 border-blue-500/30' },
                    { label: 'Responded', value: pipeline?.funnel?.responded ?? 0, color: 'from-amber-500/20 to-amber-600/10 border-amber-500/30' },
                    { label: 'Converted', value: pipeline?.funnel?.converted ?? 0, color: 'from-emerald-500/20 to-emerald-600/10 border-emerald-500/30' },
                  ].map((step, idx, arr) => (
                    <div key={step.label} className="flex items-center gap-2 flex-1">
                      <div className={`flex-1 bg-gradient-to-br ${step.color} border rounded-xl p-4 text-center`}>
                        <div className="text-2xl font-bold text-white">{step.value.toLocaleString()}</div>
                        <div className="text-xs font-medium text-cg-slate-muted mt-1">{step.label}</div>
                      </div>
                      {idx < arr.length - 1 && (
                        <ArrowRight className="w-5 h-5 text-cg-slate-strong flex-shrink-0" aria-hidden="true" />
                      )}
                    </div>
                  ))}
                </div>
                {pipeline?.conversion_rate != null && (
                  <div className="mt-3 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    <span className="text-sm text-cg-slate-muted">Conversion rate:</span>
                    <span className="text-sm font-semibold text-emerald-400">{pipeline.conversion_rate.toFixed(1)}%</span>
                  </div>
                )}
              </div>

              {/* Source Breakdown */}
              <div>
                <h2 className="text-sm font-semibold text-cg-slate-muted uppercase tracking-wider mb-3">By Source</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {Object.entries(pipeline?.by_source ?? {}).map(([source, count]) => (
                    <div
                      key={source}
                      className={`rounded-xl border p-4 flex items-center gap-3 ${SOURCE_COLORS[source] || SOURCE_COLORS.other}`}
                    >
                      <div className="flex-shrink-0">
                        {SOURCE_ICONS[source] || SOURCE_ICONS.other}
                      </div>
                      <div>
                        <div className="text-lg font-bold">{(count as number).toLocaleString()}</div>
                        <div className="text-xs capitalize opacity-80">{source.replace('_', ' ')}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Match Users */}
              <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-cg-slate-tint">Match Leads to Users</h2>
                    <p className="text-xs text-muted-foreground mt-1">Link lead records with existing platform users by email</p>
                  </div>
                  <button
                    onClick={handleMatchUsers}
                    disabled={matching}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50"
                  >
                    <Zap className={`w-4 h-4 ${matching ? 'animate-pulse' : ''}`} />
                    {matching ? 'Matching...' : 'Match Users'}
                  </button>
                </div>
                {matchResult && (
                  <div className="mt-3 flex items-center gap-4 text-sm">
                    <span className="text-emerald-400 font-medium">{matchResult.matched} matched</span>
                    <span className="text-muted-foreground">|</span>
                    <span className="text-cg-slate-muted">{matchResult.total_unmatched} unmatched</span>
                  </div>
                )}
              </div>

              {/* Recent Conversions */}
              {(pipeline?.recent_conversions?.length ?? 0) > 0 && (
                <div>
                  <h2 className="text-sm font-semibold text-cg-slate-muted uppercase tracking-wider mb-3">Recent Conversions</h2>
                  <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-cg-slate/20">
                          <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Email</th>
                          <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Source</th>
                          <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/40">
                        {pipeline?.recent_conversions?.map((c, i) => (
                          <tr key={i} className="hover:bg-cg-slate/10 transition-colors">
                            <td className="px-4 py-3 text-white">{c.email}</td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${SOURCE_COLORS[c.source] || SOURCE_COLORS.other}`}>
                                {c.source}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-muted-foreground text-xs">
                              {c.converted_at ? new Date(c.converted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Top Lists */}
              {(pipeline?.top_lists?.length ?? 0) > 0 && (
                <div>
                  <h2 className="text-sm font-semibold text-cg-slate-muted uppercase tracking-wider mb-3">Top Lists</h2>
                  <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-cg-slate/20">
                          <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Name</th>
                          <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Leads</th>
                          <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Converted</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/40">
                        {pipeline?.top_lists?.map(list => (
                          <tr key={list.id} className="hover:bg-cg-slate/10 transition-colors">
                            <td className="px-4 py-3 text-white font-medium">{list.name}</td>
                            <td className="px-4 py-3 text-right text-cg-slate-tint">{list.lead_count}</td>
                            <td className="px-4 py-3 text-right text-emerald-400 font-medium">{list.converted}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ===================== TAB 2: LEAD LISTS ===================== */}
      {activeTab === 'lists' && (
        <div className="space-y-6">
          <div className="flex items-center justify-end">
            <button
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" /> Create List
            </button>
          </div>

          {/* Create List Modal */}
          {showCreate && (
            <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-cg-slate-tint">Create Lead List</h3>
                <button aria-label="Close" onClick={() => setShowCreate(false)} className="text-muted-foreground hover:text-cg-slate-tint"><X className="w-4 h-4" aria-hidden="true" /></button>
              </div>
              <div className="space-y-3">
                <input aria-label="List name *" value={createName} onChange={e => setCreateName(e.target.value)} placeholder="List name *" className="w-full px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50" />
                <select aria-label="List type" value={createType} onChange={e => setCreateType(e.target.value)} className="w-full px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-cg-slate-tint focus:outline-none focus:border-violet-500/50 appearance-none cursor-pointer">
                  <option value="prospect">Prospect</option>
                  <option value="customer">Customer</option>
                  <option value="partner">Partner</option>
                  <option value="other">Other</option>
                </select>
                <input aria-label="Description (optional)" value={createDesc} onChange={e => setCreateDesc(e.target.value)} placeholder="Description (optional)" className="w-full px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50" />
                <button onClick={createList} disabled={creating || !createName.trim()} className="px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50">
                  {creating ? 'Creating...' : 'Create List'}
                </button>
              </div>
            </div>
          )}

          {/* Lists Table */}
          {listsLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}
            </div>
          ) : lists.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20">
              <UserPlus className="w-12 h-12 text-[#3A5A6A] mb-4" aria-hidden="true" />
              <p className="text-muted-foreground text-sm">No lead lists yet. Create one to get started.</p>
            </div>
          ) : (
            <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-cg-slate/20">
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Name</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Type</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Leads</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden md:table-cell">SendGrid</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden lg:table-cell">Created</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider w-40">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/40">
                  {lists.map(list => (
                    <tr key={list.id} className="hover:bg-cg-slate/10 transition-colors">
                      <td className="px-4 py-3">
                        <button onClick={() => viewList(list.id)} className="text-white font-medium hover:text-cg-sage-light transition-colors flex items-center gap-1.5">
                          {list.name} <ExternalLink className="w-3 h-3 text-cg-slate-strong" aria-hidden="true" />
                        </button>
                        {list.description && <div className="text-xs text-cg-slate-strong truncate max-w-xs">{list.description}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-zinc-700/50 text-cg-slate-muted capitalize">{list.lead_type}</span>
                      </td>
                      <td className="px-4 py-3 text-right text-cg-slate-tint font-medium">{list.lead_count}</td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                          list.sendgrid_list_id ? 'bg-emerald-500/15 text-emerald-400' : 'bg-zinc-700/50 text-muted-foreground'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${list.sendgrid_list_id ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
                          {list.sendgrid_list_id ? 'Synced' : 'Not synced'}
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-muted-foreground text-xs">
                        {new Date(list.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button aria-label="View leads"
                            onClick={() => viewList(list.id)}
                            className="p-1.5 rounded-lg hover:bg-cg-slate/20 text-muted-foreground hover:text-cg-slate-tint transition-colors"
                            title="View leads"
                          >
                            <ExternalLink className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            onClick={() => syncToSendGrid(list.id)}
                            disabled={syncing === list.id}
                            className="p-1.5 rounded-lg hover:bg-cg-slate/20 text-muted-foreground hover:text-emerald-400 transition-colors disabled:opacity-50"
                            title="Sync to SendGrid"
                          >
                            <CloudUpload className={`w-4 h-4 ${syncing === list.id ? 'animate-pulse' : ''}`} />
                          </button>
                          <button aria-label="Delete list"
                            onClick={() => deleteList(list.id)}
                            className="p-1.5 rounded-lg hover:bg-cg-slate/20 text-muted-foreground hover:text-red-400 transition-colors"
                            title="Delete list"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================== TAB 3: IMPORT ===================== */}
      {activeTab === 'import' && (
        <div className="space-y-6">
          {/* List Selection */}
          <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-cg-slate-tint mb-3">Target List</h2>
            <p className="text-xs text-muted-foreground mb-3">Select a list before importing leads via CSV or manual entry.</p>
            {listsLoading ? (
              <Skeleton className="h-10 w-full" />
            ) : lists.length === 0 ? (
              <div className="text-sm text-muted-foreground">
                No lists available.{' '}
                <button onClick={() => setActiveTab('lists')} className="text-cg-sage hover:text-cg-sage-light underline">
                  Create one first
                </button>
              </div>
            ) : (
              <select aria-label="Import into list"
                value={importListId}
                onChange={e => setImportListId(e.target.value)}
                className="w-full px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-cg-slate-tint focus:outline-none focus:border-violet-500/50 appearance-none cursor-pointer"
              >
                <option value="">Select a list...</option>
                {lists.map(l => (
                  <option key={l.id} value={l.id}>{l.name} ({l.lead_count} leads)</option>
                ))}
              </select>
            )}
          </div>

          {/* Source Selection */}
          <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-cg-slate-tint mb-3">Source</h2>
            <select aria-label="Import source"
              value={importSource}
              onChange={e => setImportSource(e.target.value)}
              className="w-full px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-cg-slate-tint focus:outline-none focus:border-violet-500/50 appearance-none cursor-pointer"
            >
              {SOURCE_OPTIONS.map(s => (
                <option key={s} value={s}>{s.replace('_', ' ')}</option>
              ))}
            </select>
          </div>

          {/* CSV Upload */}
          <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-cg-slate-tint mb-3">CSV Import</h2>
            <div
              onDragOver={e => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
                dragOver ? 'border-violet-500/50 bg-violet-500/5' : 'border-cg-slate/20'
              } ${!importListId ? 'opacity-50 pointer-events-none' : ''}`}
            >
              <Upload className="w-8 h-8 text-cg-slate-strong mx-auto mb-3" aria-hidden="true" />
              <p className="text-sm text-cg-slate-muted mb-2">
                {importListId
                  ? 'Drag and drop a CSV file here, or click to browse'
                  : 'Select a list above before uploading'}
              </p>
              <input aria-label="Choose a CSV file"
                ref={fileRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={e => { if (e.target.files?.[0]) handleImportFile(e.target.files[0]); }}
              />
              <button
                onClick={() => fileRef.current?.click()}
                disabled={importing || !importListId}
                className="px-4 py-2 rounded-lg bg-cg-slate/20 hover:bg-cg-slate/30 text-cg-slate-tint text-sm font-medium transition-colors disabled:opacity-50"
              >
                {importing ? 'Importing...' : 'Choose File'}
              </button>
            </div>
          </div>

          {/* Manual Add */}
          <div className="bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-sm font-semibold text-cg-slate-tint">Manual Add</h2>
                <p className="text-xs text-muted-foreground mt-1">Add a single lead manually</p>
              </div>
              {!showAddLead && (
                <button
                  onClick={() => setShowAddLead(true)}
                  disabled={!importListId}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" /> Add Lead
                </button>
              )}
            </div>

            {showAddLead && (
              <div className="space-y-3">
                {!importListId && (
                  <p className="text-xs text-amber-400">Select a target list above first.</p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <input aria-label="Email *"
                    value={newLead.email}
                    onChange={e => setNewLead({ ...newLead, email: e.target.value })}
                    placeholder="Email *"
                    className="col-span-2 px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50"
                  />
                  <input aria-label="First name"
                    value={newLead.first_name}
                    onChange={e => setNewLead({ ...newLead, first_name: e.target.value })}
                    placeholder="First name"
                    className="px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50"
                  />
                  <input aria-label="Last name"
                    value={newLead.last_name}
                    onChange={e => setNewLead({ ...newLead, last_name: e.target.value })}
                    placeholder="Last name"
                    className="px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50"
                  />
                  <input aria-label="Company"
                    value={newLead.company}
                    onChange={e => setNewLead({ ...newLead, company: e.target.value })}
                    placeholder="Company"
                    className="px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50"
                  />
                  <input aria-label="Title"
                    value={newLead.title}
                    onChange={e => setNewLead({ ...newLead, title: e.target.value })}
                    placeholder="Title"
                    className="px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-violet-500/50"
                  />
                  <select aria-label="Lead source"
                    value={newLead.source}
                    onChange={e => setNewLead({ ...newLead, source: e.target.value })}
                    className="col-span-2 px-3 py-2.5 bg-zinc-900/80 border border-cg-slate/20 rounded-lg text-sm text-cg-slate-tint focus:outline-none focus:border-violet-500/50 appearance-none cursor-pointer"
                  >
                    {SOURCE_OPTIONS.map(s => (
                      <option key={s} value={s}>{s.replace('_', ' ')}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={addLead}
                    disabled={addingLead || !newLead.email || !importListId}
                    className="px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50"
                  >
                    {addingLead ? 'Adding...' : 'Add Lead'}
                  </button>
                  <button
                    onClick={() => setShowAddLead(false)}
                    className="px-4 py-2 rounded-lg text-muted-foreground hover:text-cg-slate-tint text-sm transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
