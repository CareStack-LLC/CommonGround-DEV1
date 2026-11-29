'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, AlertCircle, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { FamilyFile } from '@/lib/api';
import {
  cancelChangeRequest,
  createChangeRequest,
  listChangeRequests,
  respondToChangeRequest,
  type ChangeRequest,
} from '@/lib/schedule-v2-api';
import { errorMessage, formatLocalDateTime, parentNames, timeZoneLabel, type ParentNames } from './format';

const STATUS_LABEL: Record<string, string> = {
  pending: 'Waiting for a response',
  approved: 'Approved',
  declined: 'Declined',
  cancelled: 'Withdrawn',
  expired: 'Expired',
};

const EXPIRY_OPTIONS = [
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '1 week' },
];

interface Props {
  family: FamilyFile;
  meId: string | undefined;
  /** Family time zone (IANA); times in requests are family-local. */
  timezone?: string;
  /** Called after an approval, so the calendar and tracker can refresh. */
  onScheduleChanged?: () => void;
}

/** Ask the other parent to change who has the children for a stretch of time, and answer their asks. */
export function ChangeRequests({ family, meId, timezone, onScheduleChanged }: Props) {
  const names = parentNames(family, meId);
  const [requests, setRequests] = useState<ChangeRequest[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [responding, setResponding] = useState<{ req: ChangeRequest; approve: boolean } | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const list = await listChangeRequests(family.id);
      setRequests(list);
      setLoadError(null);
    } catch (err) {
      setLoadError(errorMessage(err, "We couldn't load schedule change requests."));
    }
  }, [family.id]);

  useEffect(() => {
    let alive = true;
    listChangeRequests(family.id)
      .then((list) => {
        if (!alive) return;
        setRequests(list);
        setLoadError(null);
      })
      .catch((err) => alive && setLoadError(errorMessage(err, "We couldn't load schedule change requests.")));
    return () => {
      alive = false;
    };
  }, [family.id]);

  const pending = (requests ?? []).filter((r) => r.status === 'pending');
  const incoming = pending.filter((r) => r.requested_by !== meId);
  const outgoing = pending.filter((r) => r.requested_by === meId);
  const history = (requests ?? []).filter((r) => r.status !== 'pending').slice(0, 5);
  const otherJoined = Boolean(names.otherId);

  const withdraw = async (req: ChangeRequest) => {
    try {
      await cancelChangeRequest(req.id);
      setStatus('Your request was withdrawn.');
      await reload();
    } catch (err) {
      setStatus(errorMessage(err, "We couldn't withdraw that request. Try again in a moment."));
    }
  };

  return (
    <section aria-labelledby="change-requests-title" className="bg-card rounded-2xl border-2 border-border p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="change-requests-title" className="text-lg font-semibold text-foreground flex items-center gap-2">
            <ArrowLeftRight className="h-5 w-5 text-cg-slate" aria-hidden />
            Schedule changes
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Ask to change who has the children for a stretch of time. Nothing changes until the other parent
            approves.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => setCreating(true)}
          disabled={!otherJoined}
          title={otherJoined ? undefined : "The other parent hasn't joined yet."}
        >
          <Plus className="h-4 w-4 mr-1.5" aria-hidden /> Ask for a change
        </Button>
      </div>

      <p className={status ? 'mt-3 text-sm text-muted-foreground' : 'sr-only'} role="status" aria-live="polite">
        {status}
      </p>

      {loadError ? (
        <p role="alert" className="mt-3 flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4" /> {loadError}
        </p>
      ) : requests === null ? (
        <p className="mt-3 text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="mt-4 space-y-5">
          {incoming.length > 0 && (
            <RequestGroup title="Waiting for your answer">
              {incoming.map((r) => (
                <RequestItem key={r.id} req={r} names={names}>
                  <Button type="button" size="sm" variant="success" onClick={() => setResponding({ req: r, approve: true })}>
                    Approve
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setResponding({ req: r, approve: false })}>
                    Decline
                  </Button>
                </RequestItem>
              ))}
            </RequestGroup>
          )}
          {outgoing.length > 0 && (
            <RequestGroup title="You asked">
              {outgoing.map((r) => (
                <RequestItem key={r.id} req={r} names={names}>
                  <Button type="button" size="sm" variant="ghost" onClick={() => withdraw(r)}>
                    Withdraw
                  </Button>
                </RequestItem>
              ))}
            </RequestGroup>
          )}
          {history.length > 0 && (
            <RequestGroup title="Recent">
              {history.map((r) => (
                <RequestItem key={r.id} req={r} names={names} />
              ))}
            </RequestGroup>
          )}
          {requests.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No change requests yet. When either of you asks for a change, it shows up here.
            </p>
          )}
        </div>
      )}

      {creating && (
        <CreateDialog
          familyFileId={family.id}
          otherName={names.name(names.otherId)}
          timezone={timezone}
          onClose={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            setStatus(`Sent. ${names.Name(names.otherId)} can approve or decline it.`);
            await reload();
          }}
        />
      )}
      {responding && (
        <RespondDialog
          req={responding.req}
          approve={responding.approve}
          names={names}
          onClose={() => setResponding(null)}
          onDone={async (approved) => {
            setResponding(null);
            setStatus(approved ? 'Approved. The schedule now includes this change.' : 'Declined.');
            await reload();
            if (approved) onScheduleChanged?.();
          }}
        />
      )}
    </section>
  );
}

function RequestGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-foreground mb-2">{title}</h3>
      <ul className="space-y-2">{children}</ul>
    </div>
  );
}

function RequestItem({ req, names, children }: { req: ChangeRequest; names: ParentNames; children?: React.ReactNode }) {
  const statusLabel = STATUS_LABEL[req.status] ?? req.status;
  return (
    <li className="rounded-xl border border-border p-3">
      <p className="text-sm font-medium text-foreground">
        {formatLocalDateTime(req.start_local)} to {formatLocalDateTime(req.end_local)}
      </p>
      <p className="text-sm text-muted-foreground">
        {names.Name(req.requested_by)} asked for the children to be with {names.name(req.custodial_parent_id)}.
      </p>
      <p className="text-sm text-foreground mt-1 whitespace-pre-line break-words">&ldquo;{req.reason}&rdquo;</p>
      {req.response_note && (
        <p className="text-sm text-muted-foreground mt-1 break-words">Reply: {req.response_note}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span
          className={`text-xs rounded-full px-2 py-0.5 ${
            req.status === 'approved'
              ? 'bg-cg-sage-subtle text-cg-sage'
              : req.status === 'pending'
                ? 'bg-cg-amber-subtle text-cg-amber'
                : 'bg-muted text-muted-foreground'
          }`}
        >
          {statusLabel}
        </span>
        {children}
      </div>
    </li>
  );
}

function CreateDialog({
  familyFileId,
  otherName,
  timezone,
  onClose,
  onCreated,
}: {
  familyFileId: string;
  otherName: string;
  timezone?: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [withParent, setWithParent] = useState<'me' | 'other'>('me');
  const [reason, setReason] = useState('');
  const [expires, setExpires] = useState(72);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!start || !end) return setError('Choose when the change starts and ends.');
    if (end <= start) return setError('Choose an end after the start.');
    if (!reason.trim()) return setError('Add a short reason.');
    setSaving(true);
    try {
      await createChangeRequest(familyFileId, {
        // datetime-local gives "YYYY-MM-DDTHH:mm"; the API wants family-local seconds too.
        start_local: `${start}:00`,
        end_local: `${end}:00`,
        with_parent: withParent,
        reason: reason.trim(),
        expires_in_hours: expires,
      });
      onCreated();
    } catch (err) {
      setError(errorMessage(err, "We couldn't send your request. Try again in a moment."));
    } finally {
      setSaving(false);
    }
  };

  const field = 'w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground';

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Ask for a schedule change</DialogTitle>
            <DialogDescription>
              {otherName.charAt(0).toUpperCase() + otherName.slice(1)} will be asked to approve.
              {timezone && ` Times are in ${timeZoneLabel(timezone)}.`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm text-foreground space-y-1">
              <span>Starts</span>
              <input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} className={field} />
            </label>
            <label className="text-sm text-foreground space-y-1">
              <span>Ends</span>
              <input type="datetime-local" required value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} className={field} />
            </label>
          </div>
          <fieldset className="space-y-1">
            <legend className="text-sm text-foreground mb-1">During this time the children are with</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="with_parent" checked={withParent === 'me'} onChange={() => setWithParent('me')} /> You
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="with_parent" checked={withParent === 'other'} onChange={() => setWithParent('other')} />
              {otherName.charAt(0).toUpperCase() + otherName.slice(1)}
            </label>
          </fieldset>
          <label className="block text-sm text-foreground space-y-1">
            <span>Reason</span>
            <textarea
              required
              maxLength={1000}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="For example: My work trip moved, so could I have the kids the following weekend?"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </label>
          <label className="block text-sm text-foreground space-y-1">
            <span>Needs an answer within</span>
            <select value={expires} onChange={(e) => setExpires(Number(e.target.value))} className={field}>
              {EXPIRY_OPTIONS.map((o) => (
                <option key={o.hours} value={o.hours}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Sending…' : 'Send request'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RespondDialog({
  req,
  approve,
  names,
  onClose,
  onDone,
}: {
  req: ChangeRequest;
  approve: boolean;
  names: ParentNames;
  onClose: () => void;
  onDone: (approved: boolean) => void;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await respondToChangeRequest(req.id, approve, note);
      onDone(approve);
    } catch (err) {
      setError(errorMessage(err, "We couldn't save your answer. Try again in a moment."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{approve ? 'Approve this change?' : 'Decline this change?'}</DialogTitle>
          <DialogDescription>
            From {formatLocalDateTime(req.start_local)} to {formatLocalDateTime(req.end_local)}, the children would be
            with {names.name(req.custodial_parent_id)}.
            {approve && ' The shared schedule updates as soon as you approve.'}
          </DialogDescription>
        </DialogHeader>
        <label className="block text-sm text-foreground space-y-1">
          <span>Note (optional)</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Back
          </Button>
          <Button type="button" variant={approve ? 'success' : 'default'} onClick={submit} disabled={saving}>
            {saving ? 'Saving…' : approve ? 'Approve' : 'Decline'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
