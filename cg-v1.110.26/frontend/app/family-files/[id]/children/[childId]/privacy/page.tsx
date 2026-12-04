'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { API_BASE_URL, APIError, fetchAPI, getAccessToken } from '@/lib/api';
import { ChevronLeft, Download, Loader2, ShieldCheck, Trash2, UserX } from 'lucide-react';

interface ChildDataSummary {
  child_id: string;
  first_name: string;
  records: Record<string, number>;
  files: number;
  on_legal_hold: number;
  retention: Record<string, string>;
}

interface DeletionToken {
  token: string;
  expires_in_seconds: number;
  preview: { deleted: Record<string, number>; held: Record<string, number> };
}

const RETENTION_LABELS: Record<string, string> = {
  child_chat_messages: 'Chat messages',
  call_recordings: 'Call recordings',
  call_transcripts_and_monitoring: 'Call safety records',
  chat_safety_events: 'Chat safety checks',
  kidspace_usage: 'KidSpace screen time',
  chore_photos: 'Chore photos',
  device_setup_codes: 'Device setup codes',
  data_export_files: 'Download files',
  deleted_accounts: 'Deleted accounts',
};

function isAuthError(err: unknown): boolean {
  return err instanceof APIError ? err.status === 401 : false;
}

function ChildPrivacyContent() {
  const params = useParams();
  const router = useRouter();
  const familyFileId = params.id as string;
  const childId = params.childId as string;

  const [summary, setSummary] = useState<ChildDataSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);

  const [pending, setPending] = useState<DeletionToken | null>(null);
  const [typedName, setTypedName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteNote, setDeleteNote] = useState<string | null>(null);

  const [withdrawing, setWithdrawing] = useState(false);
  const [consentNote, setConsentNote] = useState<string | null>(null);

  const load = () =>
    fetchAPI<ChildDataSummary>(`/child-data/${childId}/summary`)
      .then((data) => {
        setSummary(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (isAuthError(err)) {
          router.push('/login');
          return;
        }
        setError("We couldn't load your child's privacy details. Check your connection and try again.");
      })
      .finally(() => setLoading(false));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId]);

  const name = summary?.first_name ?? 'your child';
  const totalRecords = summary ? Object.values(summary.records).reduce((a, b) => a + b, 0) : 0;

  async function downloadData() {
    setDownloading(true);
    setDownloadNote(null);
    try {
      const token = getAccessToken();
      const res = await fetch(`${API_BASE_URL}/child-data/${childId}/export`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (res.status === 202) {
        setDownloadNote("We're preparing the download. You'll get a notification with the link, which works for 24 hours.");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name}-data.zip`;
      a.click();
      URL.revokeObjectURL(url);
      setDownloadNote('Download started. Links to recordings and pictures inside it work for 24 hours.');
    } catch {
      setDownloadNote("We couldn't prepare the download. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  async function startDeletion() {
    setDeleteNote(null);
    setTypedName('');
    try {
      const data = await fetchAPI<DeletionToken>(`/child-data/${childId}/deletion-token`, {
        method: 'POST',
        body: JSON.stringify({ scope: 'all' }),
      });
      setPending(data);
    } catch {
      setDeleteNote("We couldn't start the deletion. Please try again.");
    }
  }

  async function confirmDeletion() {
    if (!pending) return;
    setDeleting(true);
    setDeleteNote(null);
    try {
      await fetchAPI(`/child-data/${childId}`, {
        method: 'DELETE',
        body: JSON.stringify({ confirmation_token: pending.token, confirm_name: typedName, scope: 'all' }),
      });
      setPending(null);
      setDeleteNote(`${name}'s data has been deleted. The other parent has been told.`);
      setLoading(true);
      void load();
    } catch (err: unknown) {
      const detail = err instanceof APIError && typeof err.message === 'string' ? err.message : '';
      setDeleteNote(detail || "We couldn't delete the data. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  async function withdrawConsent() {
    setWithdrawing(true);
    setConsentNote(null);
    try {
      await fetchAPI(`/parental-consent/${childId}/withdraw`, { method: 'POST' });
      setConsentNote(`Consent withdrawn. ${name} can't use KidSpace until a parent gives consent again.`);
    } catch {
      setConsentNote("We couldn't withdraw consent. Please try again.");
    } finally {
      setWithdrawing(false);
    }
  }

  const deletingCount = pending ? Object.values(pending.preview.deleted).reduce((a, b) => a + b, 0) : 0;
  const heldCount = pending ? Object.values(pending.preview.held).reduce((a, b) => a + b, 0) : 0;
  const nameMatches = typedName.trim().toLowerCase() === (summary?.first_name ?? '').trim().toLowerCase();

  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <PageContainer className="pb-32">
        <Link
          href={`/family-files/${familyFileId}/children/${childId}`}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground min-h-[44px]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Back to {name}&apos;s profile
        </Link>

        <h1 className="mt-2 text-2xl font-semibold text-foreground flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-cg-sage" aria-hidden="true" />
          {summary ? `${summary.first_name}'s privacy` : "Your child's privacy"}
        </h1>
        <p className="mt-1 text-muted-foreground">
          See what CommonGround keeps about your child, download it, or delete it.
        </p>

        {loading && (
          <div className="flex items-center gap-2 mt-8 text-muted-foreground" role="status">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            Loading privacy details…
          </div>
        )}

        {error && !loading && (
          <Card className="mt-6">
            <CardContent className="pt-6">
              <p role="alert" className="text-destructive">{error}</p>
              <Button className="mt-4" onClick={() => { setLoading(true); void load(); }}>Try again</Button>
            </CardContent>
          </Card>
        )}

        {summary && !loading && (
          <div className="mt-6 space-y-6">
            <Card>
              <CardContent className="pt-6 space-y-3">
                <h2 className="text-lg font-semibold text-foreground">What we keep</h2>
                <p className="text-muted-foreground">
                  {totalRecords} records and {summary.files} files about {name}: messages, calls,
                  safety checks, screen time, chores and rewards.
                  {summary.on_legal_hold > 0 && ` ${summary.on_legal_hold} of them are on legal hold and can't be deleted until the hold ends.`}
                </p>
                <h3 className="text-base font-semibold text-foreground pt-2">How long we keep it</h3>
                <dl className="grid gap-2 sm:grid-cols-[12rem_1fr]">
                  {Object.entries(summary.retention).map(([key, value]) => (
                    <div key={key} className="contents">
                      <dt className="font-medium text-foreground">{RETENTION_LABELS[key] ?? key}</dt>
                      <dd className="text-muted-foreground">{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-sm text-muted-foreground">
                  Calls are recorded only when a safety check flags something, or when a court order requires it.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6 space-y-3">
                <h2 className="text-lg font-semibold text-foreground">Download {name}&apos;s data</h2>
                <p className="text-muted-foreground">
                  A ZIP file with every record about {name}, plus links to recordings and pictures.
                </p>
                <Button onClick={downloadData} disabled={downloading} className="min-h-[44px]">
                  {downloading ? <Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden="true" /> : <Download className="h-4 w-4 mr-2" aria-hidden="true" />}
                  Download {name}&apos;s data
                </Button>
                {downloadNote && <p role="status" className="text-sm text-muted-foreground">{downloadNote}</p>}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6 space-y-3">
                <h2 className="text-lg font-semibold text-foreground">Withdraw consent</h2>
                <p className="text-muted-foreground">
                  {name} stops using KidSpace: no calls, chat or activities. Nothing is deleted.
                </p>
                <Button variant="outline" onClick={withdrawConsent} disabled={withdrawing} className="min-h-[44px]">
                  <UserX className="h-4 w-4 mr-2" aria-hidden="true" />
                  Withdraw consent for {name}
                </Button>
                {consentNote && <p role="status" className="text-sm text-muted-foreground">{consentNote}</p>}
              </CardContent>
            </Card>

            <Card className="border-destructive/40">
              <CardContent className="pt-6 space-y-3">
                <h2 className="text-lg font-semibold text-foreground">Delete {name}&apos;s data</h2>
                <p className="text-muted-foreground">
                  Deletes {name}&apos;s KidSpace login, messages, calls, recordings, safety checks, screen time,
                  chores, rewards and photos, and clears the profile details. This can&apos;t be undone.
                </p>
                <p className="text-sm text-muted-foreground">
                  Kept: your custody calendar, handoffs, expenses and messages between parents, which are
                  your records as parents; and money records, which we must keep for accounting.
                  The other parent will be told.
                </p>

                {!pending && (
                  <Button variant="destructive" onClick={startDeletion} className="min-h-[44px]">
                    <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" />
                    Delete {name}&apos;s data
                  </Button>
                )}

                {pending && (
                  <div className="space-y-3 rounded-xl border border-destructive/40 p-4">
                    <p className="text-foreground">
                      {deletingCount} records will be deleted.
                      {heldCount > 0 && ` ${heldCount} on legal hold will be kept.`}
                    </p>
                    <label htmlFor="confirm-name" className="block text-sm font-medium text-foreground">
                      Type {summary.first_name} to confirm
                    </label>
                    <input
                      id="confirm-name"
                      value={typedName}
                      onChange={(e) => setTypedName(e.target.value)}
                      autoComplete="off"
                      className="w-full max-w-xs min-h-[44px] rounded-lg border border-border bg-background px-3"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="destructive"
                        onClick={confirmDeletion}
                        disabled={!nameMatches || deleting}
                        className="min-h-[44px]"
                      >
                        {deleting && <Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden="true" />}
                        Delete {name}&apos;s data for good
                      </Button>
                      <Button variant="outline" onClick={() => setPending(null)} className="min-h-[44px]">
                        Keep the data
                      </Button>
                    </div>
                  </div>
                )}
                {deleteNote && <p role="status" className="text-sm text-muted-foreground">{deleteNote}</p>}
              </CardContent>
            </Card>
          </div>
        )}
      </PageContainer>
    </div>
  );
}

export default function ChildPrivacyPage() {
  return (
    <ProtectedRoute>
      <ChildPrivacyContent />
    </ProtectedRoute>
  );
}
