'use client';

import { useId, useState } from 'react';
import { Plus, Trash2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SimpleSelect } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  supervisionAPI,
  WEEKDAYS,
  type SupervisionProfile,
  type SupervisionWindow,
} from '@/lib/supervision-api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyFileId: string;
  /** The rules being changed, if any (prefills the form). */
  current?: SupervisionProfile | null;
  /** Whether the current rules supervise the signed-in parent. */
  currentSupervisesMe?: boolean;
  onProposed: (p: SupervisionProfile) => void;
}

type FieldErrors = Partial<Record<'duration' | 'windows' | 'topics' | 'form', string>>;

/**
 * Propose supervision rules. They take effect only after the other parent
 * approves them (backend: POST /supervision/family-files/{id}/profiles).
 */
export function SupervisionRulesDialog({
  open, onOpenChange, familyFileId, current, currentSupervisesMe, onProposed,
}: Props) {
  const uid = useId();
  // Initial values come from props; the parent remounts this dialog each time it opens.
  const [supervised, setSupervised] = useState<'me' | 'other'>(
    current && currentSupervisesMe ? 'me' : 'other',
  );
  const [duration, setDuration] = useState(String(current?.max_duration_minutes ?? 60));
  const [windows, setWindows] = useState<SupervisionWindow[]>(current?.allowed_windows ?? []);
  const [topics, setTopics] = useState<string[]>(current?.prohibited_topics ?? []);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);

  const ids = {
    who: `${uid}-who`,
    duration: `${uid}-duration`,
    durationErr: `${uid}-duration-err`,
    durationHint: `${uid}-duration-hint`,
    windowsErr: `${uid}-windows-err`,
    topicsErr: `${uid}-topics-err`,
    formErr: `${uid}-form-err`,
  };

  function validate(): FieldErrors {
    const e: FieldErrors = {};
    const n = Number(duration);
    if (!Number.isInteger(n) || n < 10 || n > 240) {
      e.duration = 'Enter a whole number of minutes from 10 to 240.';
    }
    const bad = windows.findIndex((w) => !w.start || !w.end || w.start >= w.end);
    if (bad >= 0) e.windows = `Call window ${bad + 1}: the end time must be after the start time.`;
    if (topics.some((t) => !t.trim())) e.topics = 'Fill in or remove the empty rule.';
    return e;
  }

  async function submit() {
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const p = await supervisionAPI.proposeProfile(familyFileId, {
        supervised,
        max_duration_minutes: Number(duration),
        allowed_windows: windows.length ? windows : null,
        prohibited_topics: topics.length ? topics.map((t) => t.trim()) : undefined,
      });
      onProposed(p);
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Check your connection and try again.';
      setErrors({ form: `We couldn't send these rules. ${msg}` });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="w-[calc(100%-2rem)] sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{current ? 'Propose changes to the rules' : 'Propose supervision rules'}</DialogTitle>
          <DialogDescription>
            The other parent will be asked to approve these rules. Nothing changes until they do.
          </DialogDescription>
        </DialogHeader>

        <form
          noValidate
          className="space-y-6"
          onSubmit={(ev) => {
            ev.preventDefault();
            submit();
          }}
        >
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-foreground">Whose visits are supervised?</legend>
            <RadioGroup
              value={supervised}
              onValueChange={(v) => setSupervised(v as 'me' | 'other')}
              aria-label="Whose visits are supervised?"
              className="space-y-2"
            >
              {([
                ['other', "The other parent's visits"],
                ['me', 'My visits'],
              ] as const).map(([value, label]) => (
                <div key={value} className="flex min-h-[44px] items-center gap-3">
                  <RadioGroupItem value={value} id={`${ids.who}-${value}`} />
                  <Label htmlFor={`${ids.who}-${value}`} className="text-base font-normal">
                    {label}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor={ids.duration} className="text-sm font-semibold">
              Longest a visit can last (minutes)
            </Label>
            <Input
              id={ids.duration}
              type="number"
              inputMode="numeric"
              min={10}
              max={240}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              aria-invalid={errors.duration ? true : undefined}
              aria-describedby={`${ids.durationHint}${errors.duration ? ` ${ids.durationErr}` : ''}`}
              className="max-w-[10rem]"
            />
            <p id={ids.durationHint} className="text-sm text-muted-foreground">
              From 10 to 240. The call ends for everyone at this limit.
            </p>
            {errors.duration && <FieldError id={ids.durationErr}>{errors.duration}</FieldError>}
          </div>

          <fieldset className="space-y-3" aria-describedby={errors.windows ? ids.windowsErr : undefined}>
            <legend className="text-sm font-semibold text-foreground">Allowed call windows</legend>
            <p className="text-sm text-muted-foreground">
              Times are in the family&apos;s time zone. With no windows, supervised calls can happen any
              time.
            </p>
            {windows.map((w, i) => (
              <div key={i} className="grid grid-cols-1 gap-3 rounded-xl border border-border p-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
                <div className="space-y-1">
                  <Label htmlFor={`${uid}-day-${i}`} className="text-sm font-semibold">
                    Day
                  </Label>
                  <SimpleSelect
                    id={`${uid}-day-${i}`}
                    value={String(w.weekday)}
                    onChange={(e) => updateWindow(i, { weekday: Number(e.target.value) })}
                  >
                    {WEEKDAYS.map((d, idx) => (
                      <option key={d} value={idx}>
                        {d}
                      </option>
                    ))}
                  </SimpleSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${uid}-start-${i}`} className="text-sm font-semibold">
                    From
                  </Label>
                  <Input
                    id={`${uid}-start-${i}`}
                    type="time"
                    value={w.start}
                    onChange={(e) => updateWindow(i, { start: e.target.value })}
                    aria-invalid={errors.windows ? true : undefined}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${uid}-end-${i}`} className="text-sm font-semibold">
                    Until
                  </Label>
                  <Input
                    id={`${uid}-end-${i}`}
                    type="time"
                    value={w.end}
                    onChange={(e) => updateWindow(i, { end: e.target.value })}
                    aria-invalid={errors.windows ? true : undefined}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-[44px]"
                  onClick={() => setWindows(windows.filter((_, j) => j !== i))}
                >
                  <Trash2 aria-hidden="true" />
                  Remove<span className="sr-only"> call window {i + 1}</span>
                </Button>
              </div>
            ))}
            {errors.windows && <FieldError id={ids.windowsErr}>{errors.windows}</FieldError>}
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px]"
              onClick={() => setWindows([...windows, { weekday: 0, start: '17:00', end: '19:00' }])}
            >
              <Plus aria-hidden="true" />
              Add a call window
            </Button>
          </fieldset>

          <fieldset className="space-y-3" aria-describedby={errors.topics ? ids.topicsErr : undefined}>
            <legend className="text-sm font-semibold text-foreground">Topics to keep out of the call</legend>
            <p className="text-sm text-muted-foreground">
              {topics.length
                ? 'The supervised parent is reminded of these rules before each visit.'
                : "With no topics listed, CommonGround's standard rules apply (for example, no talk about the court case and no asking the child to keep secrets)."}
            </p>
            {topics.map((t, i) => (
              <div key={i} className="flex items-end gap-2">
                <div className="flex-1 space-y-1">
                  <Label htmlFor={`${uid}-topic-${i}`} className="text-sm font-semibold">
                    Rule {i + 1}
                  </Label>
                  <Input
                    id={`${uid}-topic-${i}`}
                    value={t}
                    maxLength={200}
                    onChange={(e) => setTopics(topics.map((x, j) => (j === i ? e.target.value : x)))}
                    aria-invalid={errors.topics && !t.trim() ? true : undefined}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setTopics(topics.filter((_, j) => j !== i))}
                  aria-label={`Remove rule ${i + 1}`}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            ))}
            {errors.topics && <FieldError id={ids.topicsErr}>{errors.topics}</FieldError>}
            {topics.length < 20 && (
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setTopics([...topics, ''])}>
                <Plus aria-hidden="true" />
                Add a rule
              </Button>
            )}
          </fieldset>

          {errors.form && <FieldError id={ids.formErr}>{errors.form}</FieldError>}

          <DialogFooter className="gap-3">
            <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" className="min-h-[44px]" disabled={saving}>
              {saving ? 'Sending…' : 'Send to the other parent'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );

  function updateWindow(i: number, patch: Partial<SupervisionWindow>) {
    setWindows(windows.map((w, j) => (j === i ? { ...w, ...patch } : w)));
  }
}

function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} role="alert" className="flex items-start gap-2 text-sm font-medium text-cg-error">
      <XCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}
