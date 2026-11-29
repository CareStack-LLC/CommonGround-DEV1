'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Settings,
  ChevronLeft,
  Loader2,
  Video,
  MessageCircle,
  Film,
  Gamepad2,
  PenTool,
  Shield,
  Clock,
  Users,
  Bell,
  Save,
  AlertCircle,
  CheckCircle,
} from 'lucide-react';
import { kidcomsAPI, KidComsSettings, KidComsSettingsUpdate } from '@/lib/api';
import { KidSpaceMediaControls } from '@/components/kidcoms/kidspace-media-controls';
import { Button } from '@/components/ui/button';

const DAYS_OF_WEEK = [
  { key: 'monday', label: 'Mon', name: 'Monday' },
  { key: 'tuesday', label: 'Tue', name: 'Tuesday' },
  { key: 'wednesday', label: 'Wed', name: 'Wednesday' },
  { key: 'thursday', label: 'Thu', name: 'Thursday' },
  { key: 'friday', label: 'Fri', name: 'Friday' },
  { key: 'saturday', label: 'Sat', name: 'Saturday' },
  { key: 'sunday', label: 'Sun', name: 'Sunday' },
] as const;

const DEFAULT_SCHEDULE: Record<string, { start: string; end: string }> = {
  monday: { start: '09:00', end: '20:00' },
  tuesday: { start: '09:00', end: '20:00' },
  wednesday: { start: '09:00', end: '20:00' },
  thursday: { start: '09:00', end: '20:00' },
  friday: { start: '09:00', end: '21:00' },
  saturday: { start: '08:00', end: '21:00' },
  sunday: { start: '08:00', end: '20:00' },
};

type DaySchedule = Record<string, { start: string; end: string; enabled: boolean }>;

// Defaults used when a family has no saved KidSpace settings yet
const DEFAULT_FORM: KidComsSettingsUpdate = {
  circle_approval_mode: 'both_parents',
  enforce_availability: true,
  require_parent_notification: true,
  notify_on_session_start: true,
  notify_on_session_end: true,
  notify_on_aria_flag: true,
  allowed_features: {
    video: true,
    chat: true,
    theater: true,
    arcade: true,
    whiteboard: true,
  },
  max_session_duration_minutes: 60,
  max_daily_sessions: 5,
  max_participants_per_session: 4,
  require_parent_in_call: false,
  allow_child_to_initiate: true,
  record_sessions: false,
};

function toFormData(data: KidComsSettings): KidComsSettingsUpdate {
  return {
    circle_approval_mode: data.circle_approval_mode,
    enforce_availability: data.enforce_availability,
    availability_schedule: data.availability_schedule,
    require_parent_notification: data.require_parent_notification,
    notify_on_session_start: data.notify_on_session_start,
    notify_on_session_end: data.notify_on_session_end,
    notify_on_aria_flag: data.notify_on_aria_flag,
    allowed_features: data.allowed_features,
    max_session_duration_minutes: data.max_session_duration_minutes,
    max_daily_sessions: data.max_daily_sessions,
    max_participants_per_session: data.max_participants_per_session,
    require_parent_in_call: data.require_parent_in_call,
    allow_child_to_initiate: data.allow_child_to_initiate,
    record_sessions: data.record_sessions,
  };
}

function toSchedule(saved: KidComsSettings['availability_schedule']): DaySchedule {
  const result: DaySchedule = {};
  for (const day of DAYS_OF_WEEK) {
    const entry = saved?.[day.key] as { start: string; end: string } | undefined;
    result[day.key] = entry
      ? { start: entry.start, end: entry.end, enabled: true }
      : { ...DEFAULT_SCHEDULE[day.key], enabled: false };
  }
  return result;
}

const inputClass =
  'w-full h-11 px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]';
const checkboxClass = 'w-5 h-5 rounded accent-[var(--portal-primary)]';

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const familyFileId = searchParams.get('case');

  // Loading is derived: true until settings for the current family file arrive.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const isLoading = !!familyFileId && loadedFor !== familyFileId;

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [, setSettings] = useState<KidComsSettings | null>(null);
  const [formData, setFormData] = useState<KidComsSettingsUpdate>({});
  const [schedule, setSchedule] = useState<DaySchedule>(
    Object.fromEntries(
      DAYS_OF_WEEK.map(d => [d.key, { ...DEFAULT_SCHEDULE[d.key], enabled: true }])
    )
  );

  useEffect(() => {
    if (!familyFileId) return;

    let cancelled = false;
    kidcomsAPI
      .getSettings(familyFileId)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setSettings(data);
        setFormData(toFormData(data));
        // Load saved schedule into local state
        if (data.availability_schedule) {
          setSchedule(toSchedule(data.availability_schedule));
        }
      })
      .catch((err: unknown) => {
        console.error('Error loading settings:', err);
        // Settings may not exist yet, use defaults
        if (!cancelled) setFormData(DEFAULT_FORM);
      })
      .finally(() => {
        if (!cancelled) setLoadedFor(familyFileId);
      });

    return () => {
      cancelled = true;
    };
  }, [familyFileId]);

  async function handleSave() {
    if (!familyFileId) return;

    try {
      setIsSaving(true);
      setError(null);
      setSuccessMessage(null);
      const updated = await kidcomsAPI.updateSettings(familyFileId, formData);
      setSettings(updated);
      setSuccessMessage('KidSpace settings saved.');
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      console.error('Error saving settings:', err);
      setError("We couldn't save your KidSpace settings. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  }

  function updateFeature(feature: string, enabled: boolean) {
    setFormData((prev) => ({
      ...prev,
      allowed_features: {
        ...prev.allowed_features,
        [feature]: enabled,
      },
    }));
  }

  function updateScheduleDay(day: string, field: 'start' | 'end' | 'enabled', value: string | boolean) {
    setSchedule((prev) => {
      const updated = {
        ...prev,
        [day]: { ...prev[day], [field]: value },
      };
      // Sync to formData: only include enabled days
      const apiSchedule: Record<string, { start: string; end: string }> = {};
      for (const [k, v] of Object.entries(updated)) {
        if (v.enabled) {
          apiSchedule[k] = { start: v.start, end: v.end };
        }
      }
      setFormData((prevForm) => ({
        ...prevForm,
        availability_schedule: Object.keys(apiSchedule).length > 0 ? apiSchedule : null,
      }));
      return updated;
    });
  }

  if (!familyFileId) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="text-center p-8 max-w-md">
          <Settings className="h-16 w-16 text-muted-foreground mx-auto mb-4" aria-hidden="true" />
          <p className="text-foreground font-medium mb-2">No family file selected</p>
          <p className="text-muted-foreground mb-6">
            Open KidSpace from a family file to change its settings.
          </p>
          <Button type="button" onClick={() => router.push('/kidcoms')}>
            Go to KidSpace
          </Button>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 min-h-screen bg-background" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--portal-primary)]" aria-hidden="true" />
        <p className="text-muted-foreground">Loading KidSpace settings…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="bg-card border-b border-border">
        <div className="max-w-3xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center space-x-4">
              <button
                type="button"
                aria-label="Back to KidSpace"
                onClick={() => router.push(`/kidcoms?case=${familyFileId}`)}
                className="h-11 w-11 inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <div>
                <h1 className="text-xl font-bold text-foreground">KidSpace settings</h1>
                <p className="text-sm text-muted-foreground">Parental controls and preferences</p>
              </div>
            </div>
            <Button type="button" onClick={handleSave} disabled={isSaving}>
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isSaving ? 'Saving…' : 'Save settings'}</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        {error && (
          <div role="alert" className="p-4 bg-cg-error-subtle border border-cg-error/30 rounded-lg text-cg-error-dark flex items-center space-x-2">
            <AlertCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div role="status" className="p-4 bg-cg-sage-subtle border border-cg-sage/30 rounded-lg text-cg-sage-dark flex items-center space-x-2">
            <CheckCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Circle Approval */}
        <fieldset className="bg-card rounded-xl border border-border p-6">
          <legend className="sr-only">Circle approval</legend>
          <div className="flex items-center space-x-3 mb-4">
            <Shield className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-foreground">Circle approval</h2>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            How should Circle contacts be approved?
          </p>
          <div className="space-y-3">
            <label className="flex items-center space-x-3 cursor-pointer min-h-11">
              <input
                type="radio"
                name="approval_mode"
                checked={formData.circle_approval_mode === 'both_parents'}
                onChange={() =>
                  setFormData((prev) => ({ ...prev, circle_approval_mode: 'both_parents' }))
                }
                className="w-5 h-5 accent-[var(--portal-primary)]"
              />
              <div>
                <span className="font-medium text-foreground">Both parents must approve</span>
                <p className="text-sm text-muted-foreground">Recommended for the most safety</p>
              </div>
            </label>
            <label className="flex items-center space-x-3 cursor-pointer min-h-11">
              <input
                type="radio"
                name="approval_mode"
                checked={formData.circle_approval_mode === 'either_parent'}
                onChange={() =>
                  setFormData((prev) => ({ ...prev, circle_approval_mode: 'either_parent' }))
                }
                className="w-5 h-5 accent-[var(--portal-primary)]"
              />
              <div>
                <span className="font-medium text-foreground">Either parent can approve</span>
                <p className="text-sm text-muted-foreground">More flexible, faster approval</p>
              </div>
            </label>
          </div>
        </fieldset>

        {/* Allowed Features */}
        <fieldset className="bg-card rounded-xl border border-border p-6">
          <legend className="sr-only">Allowed features</legend>
          <div className="flex items-center space-x-3 mb-4">
            <Video className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-foreground">Allowed features</h2>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            Which features can your child use during sessions?
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              { key: 'video', label: 'Video calls', icon: Video },
              { key: 'chat', label: 'Chat', icon: MessageCircle },
              { key: 'theater', label: 'Theater', icon: Film },
              { key: 'arcade', label: 'Arcade', icon: Gamepad2 },
              { key: 'whiteboard', label: 'Whiteboard', icon: PenTool },
            ].map((feature) => {
              const Icon = feature.icon;
              const isEnabled = formData.allowed_features?.[feature.key as keyof typeof formData.allowed_features] ?? true;
              return (
                <label
                  key={feature.key}
                  className={`flex items-center space-x-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                    isEnabled
                      ? 'bg-cg-sage-subtle border-cg-sage/30'
                      : 'bg-muted border-border'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={(e) => updateFeature(feature.key, e.target.checked)}
                    className={checkboxClass}
                  />
                  <Icon className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
                  <span className="font-medium text-foreground">{feature.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Session Limits */}
        <section className="bg-card rounded-xl border border-border p-6">
          <div className="flex items-center space-x-3 mb-4">
            <Clock className="h-5 w-5 text-cg-amber" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-foreground">Session limits</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="kidspace-max-duration" className="block text-sm font-medium text-foreground mb-1">
                Longest call (minutes)
              </label>
              <input
                id="kidspace-max-duration"
                type="number"
                min={15}
                max={180}
                value={formData.max_session_duration_minutes || 60}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    max_session_duration_minutes: parseInt(e.target.value) || 60,
                  }))
                }
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="kidspace-max-daily" className="block text-sm font-medium text-foreground mb-1">
                Calls per day
              </label>
              <input
                id="kidspace-max-daily"
                type="number"
                min={1}
                max={20}
                value={formData.max_daily_sessions || 5}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    max_daily_sessions: parseInt(e.target.value) || 5,
                  }))
                }
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="kidspace-max-participants" className="block text-sm font-medium text-foreground mb-1">
                People per call
              </label>
              <input
                id="kidspace-max-participants"
                type="number"
                min={2}
                max={10}
                value={formData.max_participants_per_session || 4}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    max_participants_per_session: parseInt(e.target.value) || 4,
                  }))
                }
                className={inputClass}
              />
            </div>
          </div>
        </section>

        {/* Parental Controls */}
        <section className="bg-card rounded-xl border border-border p-6">
          <div className="flex items-center space-x-3 mb-4">
            <Users className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-foreground">Parental controls</h2>
          </div>
          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="font-medium text-foreground">Allow child to start sessions</span>
                <p className="text-sm text-muted-foreground">
                  When this is off, only parents can start calls
                </p>
              </div>
              <input
                type="checkbox"
                checked={formData.allow_child_to_initiate ?? true}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    allow_child_to_initiate: e.target.checked,
                  }))
                }
                className={checkboxClass}
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="font-medium text-foreground">Require parent in call</span>
                <p className="text-sm text-muted-foreground">
                  A parent must be present during all sessions
                </p>
              </div>
              <input
                type="checkbox"
                checked={formData.require_parent_in_call ?? false}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    require_parent_in_call: e.target.checked,
                  }))
                }
                className={checkboxClass}
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="font-medium text-foreground">Enforce availability schedule</span>
                <p className="text-sm text-muted-foreground">
                  Only allow sessions during set hours
                </p>
              </div>
              <input
                type="checkbox"
                checked={formData.enforce_availability ?? true}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    enforce_availability: e.target.checked,
                  }))
                }
                className={checkboxClass}
              />
            </label>

            {/* Availability Schedule Picker — shown when enforcement is on */}
            {formData.enforce_availability && (
              <fieldset className="ml-1 pl-4 border-l-2 border-[var(--portal-primary)]/30 space-y-3">
                <legend className="text-sm font-medium text-muted-foreground mb-1">
                  Allowed hours per day
                </legend>
                {DAYS_OF_WEEK.map((day) => {
                  const daySchedule = schedule[day.key];
                  return (
                    <div key={day.key} className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 w-20 shrink-0 cursor-pointer min-h-11">
                        <input
                          type="checkbox"
                          checked={daySchedule.enabled}
                          onChange={(e) => updateScheduleDay(day.key, 'enabled', e.target.checked)}
                          className={checkboxClass}
                          aria-label={`Allow calls on ${day.name}`}
                        />
                        <span
                          className={`text-sm font-medium ${daySchedule.enabled ? 'text-foreground' : 'text-muted-foreground line-through'}`}
                          aria-hidden="true"
                        >
                          {day.label}
                        </span>
                      </label>
                      {daySchedule.enabled ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="time"
                            value={daySchedule.start}
                            onChange={(e) => updateScheduleDay(day.key, 'start', e.target.value)}
                            aria-label={`${day.name} start time`}
                            className="h-11 px-2 py-1 text-sm border border-border rounded-md bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]"
                          />
                          <span className="text-muted-foreground text-sm" aria-hidden="true">to</span>
                          <input
                            type="time"
                            value={daySchedule.end}
                            onChange={(e) => updateScheduleDay(day.key, 'end', e.target.value)}
                            aria-label={`${day.name} end time`}
                            className="h-11 px-2 py-1 text-sm border border-border rounded-md bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]"
                          />
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground italic">No calls on {day.name}</span>
                      )}
                    </div>
                  );
                })}
              </fieldset>
            )}

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="font-medium text-foreground">Record sessions</span>
                <p className="text-sm text-muted-foreground">
                  Save recordings for parental review
                </p>
              </div>
              <input
                type="checkbox"
                checked={formData.record_sessions ?? false}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    record_sessions: e.target.checked,
                  }))
                }
                className={checkboxClass}
              />
            </label>
          </div>
        </section>

        {/* Notifications */}
        <section className="bg-card rounded-xl border border-border p-6">
          <div className="flex items-center space-x-3 mb-4">
            <Bell className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-foreground">Notifications</h2>
          </div>
          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="font-medium text-foreground">Notify when a call starts</span>
                <p className="text-sm text-muted-foreground">
                  Get notified when your child joins a call
                </p>
              </div>
              <input
                type="checkbox"
                checked={formData.notify_on_session_start ?? true}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    notify_on_session_start: e.target.checked,
                  }))
                }
                className={checkboxClass}
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="font-medium text-foreground">Notify when a call ends</span>
                <p className="text-sm text-muted-foreground">
                  Get notified when a call is over
                </p>
              </div>
              <input
                type="checkbox"
                checked={formData.notify_on_session_end ?? true}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    notify_on_session_end: e.target.checked,
                  }))
                }
                className={checkboxClass}
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="font-medium text-foreground">Notify on ARIA flags</span>
                <p className="text-sm text-muted-foreground">
                  Get alerted if chat content is flagged
                </p>
              </div>
              <input
                type="checkbox"
                checked={formData.notify_on_aria_flag ?? true}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    notify_on_aria_flag: e.target.checked,
                  }))
                }
                className={checkboxClass}
              />
            </label>
          </div>
        </section>
        {familyFileId && (
          <div className="max-w-3xl mx-auto px-4 pb-8">
            <KidSpaceMediaControls familyFileId={familyFileId} />
          </div>
        )}
      </main>
    </div>
  );
}

export default function KidComsSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center gap-3 min-h-screen bg-background" role="status">
          <Loader2 className="h-8 w-8 animate-spin text-[var(--portal-primary)]" aria-hidden="true" />
          <p className="text-muted-foreground">Loading KidSpace settings…</p>
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
