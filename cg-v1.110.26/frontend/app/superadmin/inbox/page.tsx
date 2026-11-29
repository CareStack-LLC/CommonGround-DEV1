'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Mail, RefreshCw, AlertTriangle, Check, X, Send,
  Flame, MessageSquare, Inbox, Sparkles, Brain,
  Link, ChevronDown, ChevronRight, Clock, Reply,
  Archive, Star, Filter, Search, BarChart3, Zap,
  ArrowUpRight, ArrowDownRight, Users, DollarSign,
  Headphones, Shield, TrendingUp, Eye,
} from 'lucide-react';
import { adminAPI, type MonitoredEmail, type InboxStats } from '@/lib/admin-api';

/* eslint-disable @typescript-eslint/no-explicit-any */

// ── Helpers ──────────────────────────────────────────────────────────────

function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-cg-slate/20 rounded-lg ${className}`} />;
}

function formatEmailTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays === 0) return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return date.toLocaleDateString('en-US', { weekday: 'short' });
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatFullDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) +
    ' at ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

function parseAdminNotes(notes: string | null): { priority?: string; suggested_label?: string; action_needed?: string } {
  if (!notes) return {};
  try { return JSON.parse(notes); } catch { return {}; }
}

// ── Constants ────────────────────────────────────────────────────────────

const CATEGORY_CONFIG: Record<string, { color: string; icon: any; label: string }> = {
  support: { color: 'bg-blue-500/15 text-blue-400 border-blue-500/20', icon: Headphones, label: 'Support' },
  billing: { color: 'bg-amber-500/15 text-amber-400 border-amber-500/20', icon: DollarSign, label: 'Billing' },
  feedback: { color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20', icon: MessageSquare, label: 'Feedback' },
  sales: { color: 'bg-cg-sage/15 text-cg-sage border-cg-sage/20', icon: TrendingUp, label: 'Sales' },
  legal: { color: 'bg-red-500/15 text-red-400 border-red-500/20', icon: Shield, label: 'Legal' },
  partnership: { color: 'bg-cg-sage/15 text-teal-400 border-border/20', icon: Users, label: 'Partnership' },
  onboarding: { color: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/20', icon: Zap, label: 'Onboarding' },
  notification: { color: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/20', icon: Mail, label: 'Notification' },
  personal: { color: 'bg-pink-500/15 text-pink-400 border-pink-500/20', icon: Star, label: 'Personal' },
  spam: { color: 'bg-zinc-700/50 text-muted-foreground border-zinc-700/30', icon: Archive, label: 'Spam' },
  other: { color: 'bg-zinc-700/50 text-cg-slate-muted border-zinc-700/30', icon: Mail, label: 'Other' },
};

const PRIORITY_COLORS: Record<string, { dot: string; label: string }> = {
  high: { dot: 'bg-red-500', label: 'High' },
  medium: { dot: 'bg-amber-500', label: 'Medium' },
  low: { dot: 'bg-zinc-500', label: 'Low' },
};

const INBOX_ALIASES = [
  { alias: 'hello@', full: 'hello@find-commonground.com', icon: '📬', label: 'Hello' },
  { alias: 'support@', full: 'support@find-commonground.com', icon: '🛟', label: 'Support' },
  { alias: 'info@', full: 'info@find-commonground.com', icon: 'ℹ️', label: 'Info' },
  { alias: 'sales@', full: 'sales@find-commonground.com', icon: '💼', label: 'Sales' },
  { alias: 'onboarding@', full: 'onboarding@find-commonground.com', icon: '🚀', label: 'Onboarding' },
  { alias: 'partnerships@', full: 'partnerships@find-commonground.com', icon: '🤝', label: 'Partnerships' },
  { alias: 'teejay@', full: 'teejay@find-commonground.com', icon: '👤', label: 'TeeJay' },
];

// ── Thread Grouping ──────────────────────────────────────────────────────

interface EmailThread {
  id: string; // thread_id or first email's id
  subject: string;
  emails: MonitoredEmail[];
  latestEmail: MonitoredEmail;
  category: string;
  hasUrgent: boolean;
  hasPendingDraft: boolean;
  priority: string;
  to_email: string;
}

function groupEmailsIntoThreads(emails: MonitoredEmail[]): EmailThread[] {
  const threadMap = new Map<string, MonitoredEmail[]>();

  for (const email of emails) {
    // Group by subject line (strip Re: Fwd: etc) to create threads
    const normalizedSubject = email.subject
      .replace(/^(Re|Fwd|FW|RE|Fw):\s*/gi, '')
      .replace(/^(Re|Fwd|FW|RE|Fw)\[\d+\]:\s*/gi, '')
      .trim();
    const threadKey = `${normalizedSubject}__${email.from_email}__${email.to_email}`;

    if (!threadMap.has(threadKey)) {
      threadMap.set(threadKey, []);
    }
    threadMap.get(threadKey)!.push(email);
  }

  const threads: EmailThread[] = [];
  for (const [, threadEmails] of threadMap) {
    // Sort thread emails oldest to newest for conversation view
    threadEmails.sort((a, b) => new Date(a.received_at).getTime() - new Date(b.received_at).getTime());
    const latest = threadEmails[threadEmails.length - 1];
    const notes = parseAdminNotes(latest.admin_notes ?? null);

    threads.push({
      id: latest.id,
      subject: latest.subject.replace(/^(Re|Fwd|FW|RE|Fw):\s*/gi, '').trim(),
      emails: threadEmails,
      latestEmail: latest,
      category: latest.category,
      hasUrgent: threadEmails.some(e => e.is_urgent),
      hasPendingDraft: threadEmails.some(e => e.draft_status === 'pending'),
      priority: notes.priority || 'low',
      to_email: latest.to_email,
    });
  }

  // Sort threads: urgent first, then by latest email date
  threads.sort((a, b) => {
    if (a.hasUrgent && !b.hasUrgent) return -1;
    if (!a.hasUrgent && b.hasUrgent) return 1;
    if (a.priority === 'high' && b.priority !== 'high') return -1;
    if (a.priority !== 'high' && b.priority === 'high') return 1;
    return new Date(b.latestEmail.received_at).getTime() - new Date(a.latestEmail.received_at).getTime();
  });

  return threads;
}

// ── KPI Card ─────────────────────────────────────────────────────────────

function KPICard({ label, value, icon: Icon, trend, color = 'text-white' }: {
  label: string; value: string | number; icon: any; trend?: string; color?: string;
}) {
  return (
    <div className="bg-cg-slate-deep/60 border border-cg-slate/15 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-cg-slate/30 transition-colors">
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${
        color === 'text-red-400' ? 'bg-red-500/10' :
        color === 'text-amber-400' ? 'bg-amber-500/10' :
        color === 'text-emerald-400' ? 'bg-emerald-500/10' :
        color === 'text-blue-400' ? 'bg-blue-500/10' :
        'bg-cg-slate/15'
      }`}>
        <Icon className={`w-4.5 h-4.5 ${color}`} />
      </div>
      <div>
        <div className={`text-lg font-bold ${color}`}>{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </div>
      {trend && (
        <div className={`ml-auto text-xs font-medium px-1.5 py-0.5 rounded ${
          trend.startsWith('+') ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'
        }`}>
          {trend}
        </div>
      )}
    </div>
  );
}

// ── HTML Email Detection ─────────────────────────────────────────────────

function isHtmlContent(body: string): boolean {
  if (!body) return false;
  return /<\s*(html|head|body|div|table|p|br|span|img|a|style)\b/i.test(body);
}

function stripHtmlForPreview(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
}

// ── HTML Email Renderer (sandboxed iframe) ───────────────────────────────

function HtmlEmailBody({ html }: { html: string }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(300);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    const doc = iframe.contentDocument;
    if (!doc) return;

    // Wrap email HTML with styling reset
    const wrappedHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            font-size: 14px;
            line-height: 1.6;
            color: var(--cg-slate-tint);
            background: transparent;
            padding: 8px;
            word-wrap: break-word;
            overflow-wrap: break-word;
          }
          a { color: var(--cg-sage); }
          img { max-width: 100%; height: auto; border-radius: 4px; }
          table { max-width: 100% !important; }
          blockquote {
            border-left: 3px solid var(--cg-slate);
            padding-left: 12px;
            margin: 8px 0;
            color: var(--cg-slate-muted);
          }
          pre, code {
            background: var(--cg-slate-deep);
            border-radius: 4px;
            padding: 2px 4px;
            font-size: 13px;
          }
          hr { border: none; border-top: 1px solid #2D6A8F30; margin: 12px 0; }
        </style>
      </head>
      <body>${html}</body>
      </html>
    `;

    doc.open();
    doc.write(wrappedHtml);
    doc.close();

    // Auto-resize iframe to content height
    const resize = () => {
      try {
        const h = doc.documentElement?.scrollHeight || doc.body?.scrollHeight || 300;
        setHeight(Math.min(Math.max(h + 16, 100), 800));
      } catch { /* cross-origin safety */ }
    };

    // Resize after images load
    const images = doc.querySelectorAll('img');
    if (images.length > 0) {
      let loaded = 0;
      images.forEach(img => {
        img.addEventListener('load', () => { loaded++; if (loaded >= images.length) resize(); });
        img.addEventListener('error', () => { loaded++; if (loaded >= images.length) resize(); });
      });
    }

    // Initial resize after a tick
    setTimeout(resize, 100);
    setTimeout(resize, 500);
  }, [html]);

  return (
    <iframe
      ref={iframeRef}
      sandbox="allow-same-origin"
      className="w-full border-0 rounded-lg bg-transparent"
      style={{ height: `${height}px`, minHeight: '100px' }}
      title="Email content"
    />
  );
}

// ── Thread Message Bubble ────────────────────────────────────────────────

function ThreadMessage({ email, isLatest }: { email: MonitoredEmail; isLatest: boolean }) {
  const [expanded, setExpanded] = useState(isLatest);
  const isOutbound = email.from_email.endsWith('@find-commonground.com');
  const bodyIsHtml = isHtmlContent(email.body_full || '');

  return (
    <div className={`rounded-xl border transition-all ${
      isLatest ? 'border-cg-slate/30 bg-cg-slate-deep/40' : 'border-cg-slate/10 bg-cg-slate-deep/20'
    }`}>
      {/* Message Header */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full text-left px-4 py-3 flex items-center gap-3"
      >
        {/* Avatar */}
        <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold ${
          isOutbound ? 'bg-cg-sage/20 text-cg-sage' : 'bg-cg-slate/30 text-cg-slate-muted'
        }`}>
          {(email.from_name || email.from_email).charAt(0).toUpperCase()}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className={`text-sm font-medium ${isOutbound ? 'text-cg-sage-light' : 'text-white'}`}>
              {email.from_name || email.from_email.split('@')[0]}
            </span>
            {isOutbound && (
              <span className="text-xs px-1.5 py-0.5 rounded bg-cg-sage/10 text-cg-sage font-medium">Sent</span>
            )}
            {bodyIsHtml && (
              <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 font-medium">HTML</span>
            )}
            <span className="text-xs text-cg-slate-strong ml-auto">{formatFullDate(email.received_at)}</span>
          </div>
          {!expanded && (
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              {bodyIsHtml
                ? stripHtmlForPreview(email.body_full || '')
                : (email.body_preview || email.body_full?.slice(0, 120))
              }
            </p>
          )}
        </div>

        {expanded ? <ChevronDown className="w-4 h-4 text-cg-slate-strong" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-cg-slate-strong" aria-hidden="true" />}
      </button>

      {/* Message Body */}
      {expanded && (
        <div className="px-4 pb-4 pt-0">
          <div className="flex items-center gap-3 text-xs text-muted-foreground mb-3">
            <span>From: <span className="text-cg-slate-muted">{email.from_name ? `${email.from_name} <${email.from_email}>` : email.from_email}</span></span>
            <span>→</span>
            <span>To: <span className="text-cg-slate-muted">{email.to_email}</span></span>
          </div>

          {/* Render HTML or plain text */}
          <div className="ml-11">
            {bodyIsHtml ? (
              <div className="bg-cg-ink/60 rounded-lg border border-cg-slate/15 overflow-hidden">
                <HtmlEmailBody html={email.body_full || ''} />
              </div>
            ) : (
              <div className="text-sm text-cg-slate-tint whitespace-pre-wrap leading-relaxed">
                {email.body_full}
              </div>
            )}
          </div>

          {/* AI Summary inline */}
          {email.ai_summary && (
            <div className="mt-3 ml-11 bg-violet-500/5 border border-violet-500/15 rounded-lg px-3 py-2">
              <div className="flex items-center gap-1.5 mb-1">
                <Sparkles className="w-3 h-3 text-violet-400" aria-hidden="true" />
                <span className="text-xs font-semibold text-violet-300">AI Summary</span>
              </div>
              <p className="text-xs text-cg-slate-tint">{email.ai_summary}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Main Page ────────────────────────────────────────────────────────────

export default function InboxPage() {
  const [emails, setEmails] = useState<MonitoredEmail[]>([]);
  const [stats, setStats] = useState<InboxStats | null>(null);
  const [total, setTotal] = useState(0);
  const [selectedThread, setSelectedThread] = useState<EmailThread | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState('');
  const [recipientFilter, setRecipientFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [urgentOnly, setUrgentOnly] = useState(false);

  // Reply
  const [customReply, setCustomReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [generatingReply, setGeneratingReply] = useState(false);
  const [replyInstructions, setReplyInstructions] = useState('');
  const [showReplyComposer, setShowReplyComposer] = useState(false);

  // AI Analysis
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<any>(null);
  const [showAnalysis, setShowAnalysis] = useState(false);

  // KPIs
  const [kpis, setKpis] = useState<any>(null);

  // OAuth
  const [connectingOAuth, setConnectingOAuth] = useState(false);
  const searchParams = useSearchParams();
  const oauthHandled = useRef(false);
  const successTimeout = useRef<NodeJS.Timeout>(undefined);

  // Gmail connection status (Wave 5 endpoint). When not connected we stop
  // polling — previously the page hit /admin/emails every 30s forever,
  // spamming logs and producing a misleading "0 emails" state with no
  // banner telling the admin why.
  type InboxStatusShape = {
    status?: string;
    connected?: boolean;
    client_configured?: boolean;
    message?: string;
  };
  const [inboxStatus, setInboxStatus] = useState<InboxStatusShape | null>(null);
  const [statusLoaded, setStatusLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await adminAPI.getInboxStatus();
        if (!cancelled) setInboxStatus(s as InboxStatusShape);
      } catch {
        if (!cancelled) setInboxStatus({ connected: false, status: 'not_configured' });
      } finally {
        if (!cancelled) setStatusLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const gmailConnected = !!inboxStatus?.connected;
  const clientConfigured = inboxStatus?.client_configured !== false; // default true if absent

  const showSuccessMsg = (msg: string) => {
    setSuccess(msg);
    if (successTimeout.current) clearTimeout(successTimeout.current);
    successTimeout.current = setTimeout(() => setSuccess(null), 4000);
  };

  // Handle OAuth callback
  useEffect(() => {
    const code = searchParams.get('oauth_code');
    const oauthError = searchParams.get('oauth_error');
    if (oauthError && !oauthHandled.current) {
      oauthHandled.current = true;
      setError(`Google OAuth failed: ${oauthError}`);
      window.history.replaceState({}, '', '/superadmin/inbox');
    }
    if (code && !oauthHandled.current) {
      oauthHandled.current = true;
      (async () => {
        try {
          await adminAPI.exchangeOAuthCode(code);
          showSuccessMsg('Google account connected!');
          window.history.replaceState({}, '', '/superadmin/inbox');
        } catch (err: unknown) {
          setError(err instanceof Error ? err.message : 'We couldn’t connect. Try again.');
          window.history.replaceState({}, '', '/superadmin/inbox');
        }
      })();
    }
  }, [searchParams]);

  // ── Data Fetching ──────────────────────────────────────────────────────

  const fetchEmails = useCallback(async () => {
    try {
      const [emailResult, statsResult] = await Promise.all([
        adminAPI.getEmails({
          category: categoryFilter || undefined,
          is_urgent: urgentOnly ? true : undefined,
          limit: 100,
        }),
        adminAPI.getInboxStats(),
      ]);
      setEmails(emailResult.emails);
      setTotal(emailResult.total);
      setStats(statsResult);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t load emails. Try again.');
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, urgentOnly]);

  useEffect(() => {
    // Only hit /admin/emails once Gmail is actually connected. Prevents
    // the polling loop from spamming when OAuth isn't done yet.
    if (statusLoaded && gmailConnected) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch once Gmail is connected; the loader sets state after its first await
      fetchEmails();
    } else if (statusLoaded && !gmailConnected) {
      // Flush the loading spinner so the banner can render.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reacts to the Gmail status fetched above
      setLoading(false);
    }
  }, [fetchEmails, statusLoaded, gmailConnected]);

  // Auto-poll every 30 seconds — skipped entirely when Gmail is disconnected.
  useEffect(() => {
    if (!statusLoaded || !gmailConnected) return;
    const interval = setInterval(fetchEmails, 30000);
    return () => clearInterval(interval);
  }, [fetchEmails, statusLoaded, gmailConnected]);

  // Fetch KPIs (only if connected — otherwise the backend has nothing
  // useful to report and the call just errors in the console).
  useEffect(() => {
    if (!gmailConnected) return;
    adminAPI.getInboxKPIs().then(setKpis).catch(() => {});
  }, [gmailConnected]);

  // ── Threads ────────────────────────────────────────────────────────────

  const allThreads = groupEmailsIntoThreads(emails);

  const filteredThreads = allThreads.filter(t => {
    if (recipientFilter && t.to_email !== recipientFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchesSubject = t.subject.toLowerCase().includes(q);
      const matchesSender = t.emails.some(e =>
        (e.from_name || '').toLowerCase().includes(q) ||
        e.from_email.toLowerCase().includes(q)
      );
      if (!matchesSubject && !matchesSender) return false;
    }
    if (urgentOnly && !t.hasUrgent) return false;
    return true;
  });

  // ── Actions ────────────────────────────────────────────────────────────

  const syncInbox = async () => {
    try {
      setSyncing(true);
      setError(null);
      await adminAPI.syncInbox();
      showSuccessMsg('Inbox synced successfully');
      await (() => { setLoading(true); setError(null); return fetchEmails(); })();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  // One-shot re-categorize for emails synced before the alias-routing fix.
  // Everything previously landed on the "TeeJay" tab because the backend
  // stored to_email as the authenticated OAuth account, not the actual
  // Delivered-To alias. Runs on-demand (cheap after the first pass —
  // idempotent).
  const [backfilling, setBackfilling] = useState(false);
  const backfillAliases = async () => {
    try {
      setBackfilling(true);
      setError(null);
      const result = await adminAPI.backfillAliases();
      if (result.reason) {
        setError(`Backfill could not run: ${result.reason}`);
      } else {
        showSuccessMsg(
          `Re-routed ${result.updated} of ${result.checked} emails to their correct alias tab`,
        );
        await (() => { setLoading(true); setError(null); return fetchEmails(); })();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Backfill failed');
    } finally {
      setBackfilling(false);
    }
  };

  const selectThread = async (thread: EmailThread) => {
    try {
      // Load full detail for latest email
      const detail = await adminAPI.getEmailDetail(thread.latestEmail.id);
      const updatedThread = { ...thread };
      updatedThread.emails = thread.emails.map(e =>
        e.id === detail.id ? detail : e
      );
      updatedThread.latestEmail = detail;
      setSelectedThread(updatedThread);
      setCustomReply('');
      setShowReplyComposer(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t load email. Try again.');
    }
  };

  const generateAIReply = async () => {
    if (!selectedThread) return;
    try {
      setGeneratingReply(true);
      setError(null);
      const result = await adminAPI.generateReply(selectedThread.latestEmail.id, replyInstructions);
      setCustomReply(result.draft_response);
      setReplyInstructions('');
      setShowReplyComposer(true);
      showSuccessMsg(`AI reply generated (${result.thread_length} messages, via ${result.provider})`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t generate reply. Try again.');
    } finally {
      setGeneratingReply(false);
    }
  };

  const sendReply = async () => {
    if (!selectedThread || !customReply.trim()) return;
    try {
      setSendingReply(true);
      await adminAPI.sendReply(selectedThread.latestEmail.id, customReply);
      showSuccessMsg('Reply sent');
      setCustomReply('');
      setShowReplyComposer(false);
      await (() => { setLoading(true); setError(null); return fetchEmails(); })();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t send. Try again.');
    } finally {
      setSendingReply(false);
    }
  };

  const approveDraft = async () => {
    if (!selectedThread) return;
    try {
      await adminAPI.approveDraft(selectedThread.latestEmail.id);
      showSuccessMsg('Draft approved & sent');
      await (() => { setLoading(true); setError(null); return fetchEmails(); })();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t approve. Try again.');
    }
  };

  const rejectDraft = async () => {
    if (!selectedThread) return;
    try {
      await adminAPI.rejectDraft(selectedThread.latestEmail.id);
      showSuccessMsg('Draft rejected');
      await (() => { setLoading(true); setError(null); return fetchEmails(); })();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'We couldn’t reject. Try again.');
    }
  };

  const runAnalysis = async () => {
    try {
      setAnalyzing(true);
      const result = await adminAPI.analyzeInbox();
      if (result.analysis) {
        setAnalysis(result);
        setShowAnalysis(true);
      } else {
        setError(result.error || 'No analysis available');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  const connectGoogleOAuth = async () => {
    try {
      setConnectingOAuth(true);
      const result = await adminAPI.getOAuthUrl();
      window.open(result.url, '_blank');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'OAuth failed');
    } finally {
      setConnectingOAuth(false);
    }
  };

  // ── Computed Stats ─────────────────────────────────────────────────────

  const urgentCount = allThreads.filter(t => t.hasUrgent).length;
  const pendingDrafts = allThreads.filter(t => t.hasPendingDraft).length;
  const highPriority = allThreads.filter(t => t.priority === 'high').length;
  const categoryCounts = emails.reduce((acc, e) => {
    acc[e.category] = (acc[e.category] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  // ── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Mail className="w-5 h-5 text-cg-sage" aria-hidden="true" /> Command Inbox
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {total} emails · {allThreads.length} threads ·{' '}
            {gmailConnected ? 'Auto-refreshes every 30s' : 'Polling paused'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={runAnalysis} disabled={analyzing || !gmailConnected} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 text-xs font-medium transition-colors disabled:opacity-50">
            <Brain className={`w-3.5 h-3.5 ${analyzing ? 'animate-pulse' : ''}`} /> {analyzing ? 'Analyzing...' : 'AI Summary'}
          </button>
          <button onClick={connectGoogleOAuth} disabled={connectingOAuth || !clientConfigured} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cg-slate/20 hover:bg-cg-slate/30 text-cg-slate-muted text-xs font-medium transition-colors disabled:opacity-50">
            <Link className="w-3.5 h-3.5" aria-hidden="true" /> Connect
          </button>
          <button type="button" onClick={syncInbox} disabled={syncing || !gmailConnected} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-xs font-medium transition-colors disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" /> {syncing ? 'Syncing...' : 'Sync Now'}
          </button>
          <button type="button"
            onClick={backfillAliases}
            disabled={backfilling || !gmailConnected}
            title="Re-tag previously-synced emails with their real recipient alias (info@, partnerships@, etc.). Safe to run anytime."
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cg-slate/15 hover:bg-cg-slate/25 text-cg-slate-muted text-xs font-medium transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${backfilling ? 'animate-spin' : ''}`} aria-hidden="true" /> {backfilling ? 'Re-tagging...' : 'Fix alias tabs'}
          </button>
        </div>
      </div>

      {/* ── Gmail status banner (hidden when connected) ─────────────────── */}
      {statusLoaded && !gmailConnected && (
        !clientConfigured ? (
          <div className="flex items-start gap-3 px-4 py-3 rounded-lg border border-red-500/30 bg-red-500/10 text-red-100 text-sm">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-400" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-semibold">Gmail OAuth client isn&apos;t set up.</p>
              <p className="text-xs text-red-200/80 mt-1">
                The <code>GOOGLE_OAUTH_CLIENT_SECRET</code> env var isn&apos;t set on the API server.
                Add it in Render (or your backend host) and restart — the Connect button won&apos;t do anything until then.
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3 px-4 py-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-100 text-sm">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-semibold">Gmail isn&apos;t connected yet.</p>
              <p className="text-xs text-amber-200/80 mt-1">
                Click <span className="font-semibold">Connect</span> to sign in with the Google account you want to monitor.
                Nothing will poll until the OAuth handshake completes — you won&apos;t miss emails, we just stopped hitting an empty endpoint every 30s.
              </p>
            </div>
          </div>
        )
      )}

      {/* ── KPI Row ─────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KPICard label="Total Emails" value={total} icon={Mail} color="text-white" />
        <KPICard label="Urgent" value={urgentCount} icon={Flame} color={urgentCount > 0 ? 'text-red-400' : 'text-white'} />
        <KPICard label="High Priority" value={highPriority} icon={AlertTriangle} color={highPriority > 0 ? 'text-amber-400' : 'text-white'} />
        <KPICard label="Pending Drafts" value={pendingDrafts} icon={MessageSquare} color={pendingDrafts > 0 ? 'text-emerald-400' : 'text-white'} />
      </div>

      {/* ── Inbox Aliases ───────────────────────────────────────────────── */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          onClick={() => setRecipientFilter('')}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border whitespace-nowrap text-xs font-medium transition-all flex-shrink-0 ${
            !recipientFilter
              ? 'bg-cg-sage/15 border-cg-sage/30 text-cg-sage-light'
              : 'bg-cg-slate-deep/40 border-cg-slate/15 text-cg-slate-muted hover:border-cg-slate/30'
          }`}
        >
          <Inbox className="w-3.5 h-3.5" aria-hidden="true" /> All ({total})
        </button>
        {INBOX_ALIASES.map(({ alias, full, icon, label }) => {
          const count = emails.filter(e => e.to_email === full).length;
          const isActive = recipientFilter === full;
          return (
            <button
              key={alias}
              onClick={() => setRecipientFilter(isActive ? '' : full)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border whitespace-nowrap text-xs font-medium transition-all flex-shrink-0 ${
                isActive
                  ? 'bg-cg-sage/15 border-cg-sage/30 text-cg-sage-light'
                  : count > 0
                    ? 'bg-cg-slate-deep/40 border-cg-slate/15 text-cg-slate-muted hover:border-cg-slate/30'
                    : 'bg-cg-slate-deep/20 border-cg-slate/10 text-cg-slate-strong'
              }`}
            >
              <span>{icon}</span> {label} {count > 0 && <span className="bg-cg-slate/30 px-1.5 py-0.5 rounded-full text-xs">{count}</span>}
            </button>
          );
        })}
      </div>

      {/* ── Alerts ──────────────────────────────────────────────────────── */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 flex items-center gap-3">
          <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0" aria-hidden="true" />
          <p className="text-sm text-red-300 flex-1">{error}</p>
          <button aria-label="Dismiss" onClick={() => setError(null)} className="text-red-400 hover:text-red-300"><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          <p className="text-sm text-emerald-300">{success}</p>
        </div>
      )}

      {/* ── AI Analysis Panel ───────────────────────────────────────────── */}
      {showAnalysis && analysis?.analysis && (
        <div className="bg-violet-500/5 border border-violet-500/20 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Brain className="w-5 h-5 text-violet-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-violet-300">AI Inbox Intelligence</h2>
              <span className="text-xs text-muted-foreground">{analysis.email_count} emails · via {analysis.provider}</span>
            </div>
            <button aria-label="Close" onClick={() => setShowAnalysis(false)} className="text-muted-foreground hover:text-white"><X className="w-4 h-4" aria-hidden="true" /></button>
          </div>
          {analysis.analysis.summary && (
            <p className="text-sm text-cg-slate-tint leading-relaxed">{analysis.analysis.summary}</p>
          )}
          {analysis.analysis.action_items?.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-cg-slate-muted uppercase tracking-wider mb-2">Action Items</h3>
              <div className="space-y-1.5">
                {analysis.analysis.action_items.map((item: any, i: number) => (
                  <div key={i} className="flex items-start gap-2 text-sm">
                    <span className={`inline-flex px-1.5 py-0.5 rounded text-xs font-medium mt-0.5 ${
                      item.priority === 'high' ? 'bg-red-500/15 text-red-400' :
                      item.priority === 'medium' ? 'bg-amber-500/15 text-amber-400' :
                      'bg-zinc-700/50 text-cg-slate-muted'
                    }`}>{item.priority}</span>
                    <span className="text-cg-slate-tint">{item.action}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {analysis.analysis.recommendations?.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-cg-slate-muted uppercase tracking-wider mb-2">Recommendations</h3>
              <ul className="space-y-1">
                {analysis.analysis.recommendations.map((r: string, i: number) => (
                  <li key={i} className="text-sm text-cg-slate-tint flex items-start gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400 mt-0.5 flex-shrink-0" aria-hidden="true" /> {r}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* ── Main Split Layout ───────────────────────────────────────────── */}
      <div className="flex gap-4" style={{ height: 'calc(100vh - 380px)', minHeight: '500px' }}>

        {/* ── Left: Category Sidebar ────────────────────────────────────── */}
        <div className="w-44 flex-shrink-0 space-y-1">
          <button
            onClick={() => setCategoryFilter('')}
            className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              !categoryFilter ? 'bg-cg-slate/20 text-white' : 'text-cg-slate-muted hover:bg-cg-slate/10'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" aria-hidden="true" /> All Mail
            <span className="ml-auto text-xs bg-cg-slate/30 px-1.5 py-0.5 rounded-full">{total}</span>
          </button>
          {urgentCount > 0 && (
            <button
              onClick={() => setUrgentOnly(!urgentOnly)}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                urgentOnly ? 'bg-red-500/15 text-red-400' : 'text-red-400/70 hover:bg-red-500/10'
              }`}
            >
              <Flame className="w-3.5 h-3.5" aria-hidden="true" /> Urgent
              <span className="ml-auto text-xs bg-red-500/20 px-1.5 py-0.5 rounded-full">{urgentCount}</span>
            </button>
          )}
          <div className="h-px bg-cg-slate/15 my-2" />
          {Object.entries(categoryCounts)
            .sort(([, a], [, b]) => b - a)
            .map(([cat, count]) => {
              const cfg = CATEGORY_CONFIG[cat] || CATEGORY_CONFIG.other;
              const Icon = cfg.icon;
              return (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(categoryFilter === cat ? '' : cat)}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    categoryFilter === cat ? `${cfg.color}` : 'text-cg-slate-muted hover:bg-cg-slate/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {cfg.label}
                  <span className="ml-auto text-xs opacity-60">{count}</span>
                </button>
              );
            })}
        </div>

        {/* ── Center: Thread List ────────────────────────────────────────── */}
        <div className="w-[340px] flex-shrink-0 bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden flex flex-col">
          {/* Search */}
          <div className="px-3 py-2.5 border-b border-cg-slate/15">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-cg-slate-strong" aria-hidden="true" />
              <input aria-label="Search threads"
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search threads"
                className="w-full pl-8 pr-3 py-1.5 bg-cg-slate-deep border border-cg-slate/15 rounded-lg text-xs text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-cg-sage/30 surface-dark"
              />
            </div>
          </div>

          {/* Thread List */}
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="p-3 space-y-2">
                {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[72px]" />)}
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 px-4">
                <Inbox className="w-10 h-10 text-[#3A5A6A] mb-3" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">No threads found</p>
              </div>
            ) : filteredThreads.map(thread => {
              const isSelected = selectedThread?.id === thread.id;
              const cfg = CATEGORY_CONFIG[thread.category] || CATEGORY_CONFIG.other;
              const pri = PRIORITY_COLORS[thread.priority];

              return (
                <button
                  key={thread.id}
                  onClick={() => selectThread(thread)}
                  className={`w-full text-left px-4 py-3 border-b border-cg-slate/10 hover:bg-cg-slate/10 transition-colors ${
                    isSelected ? 'bg-cg-slate/20 border-l-2 border-l-cg-sage' : ''
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {/* Priority dot */}
                    {pri && <span className={`w-2 h-2 rounded-full flex-shrink-0 mt-1.5 ${pri.dot}`} />}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-sm text-white font-medium truncate">
                          {thread.latestEmail.from_name || thread.latestEmail.from_email.split('@')[0]}
                        </span>
                        {thread.emails.length > 1 && (
                          <span className="text-xs text-muted-foreground bg-cg-slate/20 px-1.5 py-0.5 rounded-full flex-shrink-0">
                            {thread.emails.length}
                          </span>
                        )}
                        <span className="text-xs text-cg-slate-strong ml-auto flex-shrink-0">{formatEmailTime(thread.latestEmail.received_at)}</span>
                      </div>
                      <div className="text-xs text-cg-slate-muted truncate">{thread.subject}</div>
                      <div className="flex items-center gap-1.5 mt-1">
                        {thread.hasUrgent && <Flame className="w-3 h-3 text-red-400" aria-hidden="true" />}
                        {thread.hasPendingDraft && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-medium">Draft</span>
                        )}
                        <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${cfg.color}`}>{cfg.label}</span>
                        <span className="text-xs text-cg-slate-strong truncate">→ {thread.to_email.split('@')[0]}@</span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Right: Thread Detail ──────────────────────────────────────── */}
        <div className="flex-1 bg-cg-slate-deep/60 border border-cg-slate/20 rounded-xl overflow-hidden flex flex-col">
          {selectedThread ? (
            <>
              {/* Thread Header */}
              <div className="px-5 py-4 border-b border-cg-slate/15">
                <div className="flex items-center gap-2 mb-2 flex-wrap">
                  {selectedThread.hasUrgent && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-500/15 text-red-400">
                      <Flame className="w-3 h-3" aria-hidden="true" /> Urgent
                    </span>
                  )}
                  {PRIORITY_COLORS[selectedThread.priority] && selectedThread.priority !== 'low' && (
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                      selectedThread.priority === 'high' ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'
                    }`}>
                      {PRIORITY_COLORS[selectedThread.priority].label} Priority
                    </span>
                  )}
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                    (CATEGORY_CONFIG[selectedThread.category] || CATEGORY_CONFIG.other).color
                  }`}>
                    {(CATEGORY_CONFIG[selectedThread.category] || CATEGORY_CONFIG.other).label}
                  </span>
                  {selectedThread.hasPendingDraft && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/15 text-amber-400">Pending Draft</span>
                  )}
                </div>
                <h2 className="text-lg font-semibold text-white">{selectedThread.subject}</h2>
                <p className="text-xs text-muted-foreground mt-1">
                  {selectedThread.emails.length} message{selectedThread.emails.length > 1 ? 's' : ''} in thread · To: {selectedThread.to_email}
                </p>
              </div>

              {/* Thread Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {selectedThread.emails.map((email, i) => (
                  <ThreadMessage
                    key={email.id}
                    email={email}
                    isLatest={i === selectedThread.emails.length - 1}
                  />
                ))}

                {/* AI Draft Response (if pending) */}
                {selectedThread.latestEmail.ai_draft_response && selectedThread.latestEmail.draft_status === 'pending' && (
                  <div className="bg-emerald-500/5 border border-cg-sage/25 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-6 h-6 rounded-full bg-cg-sage/20 flex items-center justify-center">
                        <Sparkles className="w-3.5 h-3.5 text-cg-sage" aria-hidden="true" />
                      </div>
                      <span className="text-xs font-semibold text-cg-sage-light">AI Draft Reply</span>
                      <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-medium">Pending Review</span>
                    </div>
                    <p className="text-sm text-cg-slate-tint whitespace-pre-wrap leading-relaxed mb-4">
                      {selectedThread.latestEmail.ai_draft_response}
                    </p>
                    <div className="flex items-center gap-2">
                      <button onClick={approveDraft} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-xs font-medium transition-colors">
                        <Send className="w-3.5 h-3.5" aria-hidden="true" /> Approve & Send
                      </button>
                      <button onClick={() => { setCustomReply(selectedThread.latestEmail.ai_draft_response || ''); setShowReplyComposer(true); }} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cg-slate/20 hover:bg-cg-slate/30 text-cg-slate-muted text-xs font-medium transition-colors">
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Edit Before Sending
                      </button>
                      <button onClick={rejectDraft} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-medium transition-colors">
                        <X className="w-3.5 h-3.5" aria-hidden="true" /> Reject
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Reply Composer */}
              <div className="border-t border-cg-slate/15">
                {!showReplyComposer ? (
                  <div className="flex items-center gap-2 px-4 py-3">
                    <button
                      onClick={() => setShowReplyComposer(true)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-slate/20 hover:bg-cg-slate/30 text-cg-slate-tint text-xs font-medium transition-colors"
                    >
                      <Reply className="w-3.5 h-3.5" aria-hidden="true" /> Reply
                    </button>
                    <button
                      onClick={generateAIReply}
                      disabled={generatingReply}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage/15 hover:bg-cg-sage/25 text-cg-sage text-xs font-medium transition-colors disabled:opacity-50"
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${generatingReply ? 'animate-pulse' : ''}`} />
                      {generatingReply ? 'Generating...' : 'AI Reply'}
                    </button>
                  </div>
                ) : (
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-cg-slate-tint">Compose Reply</span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={generateAIReply}
                          disabled={generatingReply}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cg-sage/15 hover:bg-cg-sage/25 text-cg-sage text-xs font-medium transition-colors disabled:opacity-50"
                        >
                          <Sparkles className={`w-3 h-3 ${generatingReply ? 'animate-pulse' : ''}`} />
                          {generatingReply ? 'Generating...' : 'AI Generate'}
                        </button>
                        <button aria-label="Close" onClick={() => { setShowReplyComposer(false); setCustomReply(''); }} className="text-muted-foreground hover:text-white">
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <input aria-label="AI instructions: e.g., be empathetic, mention refund policy"
                      type="text"
                      value={replyInstructions}
                      onChange={e => setReplyInstructions(e.target.value)}
                      placeholder="AI instructions: e.g., be empathetic, mention refund policy"
                      className="w-full px-3 py-1.5 bg-cg-slate-deep border border-cg-slate/15 rounded-lg text-xs text-cg-slate-tint placeholder:text-cg-slate-strong focus:outline-none focus:border-cg-sage/30 surface-dark"
                    />
                    <textarea aria-label="Your reply or generate with AI"
                      value={customReply}
                      onChange={e => setCustomReply(e.target.value)}
                      placeholder="Type your reply or generate with AI"
                      rows={4}
                      className="w-full px-3 py-2.5 bg-cg-slate-deep border border-cg-slate/15 rounded-lg text-sm text-white placeholder:text-cg-slate-strong focus:outline-none focus:border-cg-sage/40 resize-none surface-dark"
                    />
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-cg-slate-strong">CommonGround signature auto-attached</span>
                      <button
                        onClick={sendReply}
                        disabled={sendingReply || !customReply.trim()}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cg-sage hover:bg-cg-sage-light text-white text-sm font-medium transition-colors disabled:opacity-50"
                      >
                        <Send className={`w-4 h-4 ${sendingReply ? 'animate-pulse' : ''}`} />
                        {sendingReply ? 'Sending...' : 'Send'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-2xl bg-cg-slate/10 flex items-center justify-center mb-4">
                <Mail className="w-8 h-8 text-[#3A5A6A]" aria-hidden="true" />
              </div>
              <p className="text-muted-foreground text-sm font-medium">Select a thread to view conversation</p>
              <p className="text-cg-slate-strong text-xs mt-1">Messages are grouped by conversation thread</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
