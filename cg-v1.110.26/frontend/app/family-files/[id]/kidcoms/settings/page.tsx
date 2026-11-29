'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import {
  Settings,
  ChevronLeft,
  Loader2,
  Video,
  MessageCircle,
  Film,
  Gamepad2,
  PenTool,
  Bell,
  Clock,
  Users,
  Shield,
  Save,
  CheckCircle,
  XCircle,
} from 'lucide-react';
import { kidcomsAPI, familyFilesAPI, KidComsSettings, KidComsSettingsUpdate } from '@/lib/api';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { KidSpaceMediaControls } from '@/components/kidcoms/kidspace-media-controls';
import Link from 'next/link';
import { ChevronRight, ShieldCheck } from 'lucide-react';
import { useFamilyFeatures } from '@/hooks/use-family-features';

export default function KidComsSettingsPage() {
  const params = useParams();
  const familyFileId = params.id as string;
  const supervisionOn = useFamilyFeatures(familyFileId).isOn('supervised_visits');

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [familyTitle, setFamilyTitle] = useState<string>('');
  const [settings, setSettings] = useState<KidComsSettings | null>(null);

  // State is only set in promise callbacks, so this can run from an effect.
  const fetchSettings = () =>
    Promise.all([kidcomsAPI.getSettings(familyFileId), familyFilesAPI.get(familyFileId)])
      .then(([settingsData, familyData]) => {
        setSettings(settingsData);
        setFamilyTitle(familyData.title);
      })
      .catch((err: unknown) => {
        console.error('Error loading settings:', err);
        setError("We couldn't load KidSpace settings. Check your connection and try again.");
      })
      .finally(() => setIsLoading(false));

  function loadSettings() {
    setIsLoading(true);
    setError(null);
    void fetchSettings();
  }

  useEffect(() => {
    void fetchSettings();
  }, [familyFileId]);

  async function handleSave() {
    if (!settings) return;

    try {
      setIsSaving(true);
      setError(null);
      setSuccess(null);

      const updateData: KidComsSettingsUpdate = {
        circle_approval_mode: settings.circle_approval_mode,
        enforce_availability: settings.enforce_availability,
        require_parent_notification: settings.require_parent_notification,
        notify_on_session_start: settings.notify_on_session_start,
        notify_on_session_end: settings.notify_on_session_end,
        notify_on_aria_flag: settings.notify_on_aria_flag,
        allowed_features: settings.allowed_features,
        max_session_duration_minutes: settings.max_session_duration_minutes,
        max_daily_sessions: settings.max_daily_sessions,
        max_participants_per_session: settings.max_participants_per_session,
        require_parent_in_call: settings.require_parent_in_call,
        allow_child_to_initiate: settings.allow_child_to_initiate,
        record_sessions: settings.record_sessions,
      };

      const updated = await kidcomsAPI.updateSettings(familyFileId, updateData);
      setSettings(updated);
      setSuccess('Settings saved.');
    } catch (err) {
      console.error('Error saving settings:', err);
      setError("We couldn't save your settings. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  }

  function updateFeature(feature: keyof KidComsSettings['allowed_features'], value: boolean) {
    if (!settings) return;
    setSettings({
      ...settings,
      allowed_features: {
        ...settings.allowed_features,
        [feature]: value,
      },
    });
  }

  if (isLoading) {
    return (
      <ProtectedRoute>
        <div className="min-h-screen bg-background pb-20 lg:pb-0">
          <Navigation />
          <div className="flex flex-col items-center justify-center py-32" role="status">
            <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground font-medium">Loading KidSpace settings…</p>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  if (!settings) {
    return (
      <ProtectedRoute>
        <div className="min-h-screen bg-background pb-20 lg:pb-0">
          <Navigation />
          <div className="flex flex-col items-center justify-center gap-4 py-32 px-4 text-center">
            <p role="alert" className="text-foreground font-medium">
              {error || "We couldn't load KidSpace settings. Check your connection and try again."}
            </p>
            <Button onClick={loadSettings}>Try again</Button>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />

        <PageContainer background="transparent">
          {/* Page Header */}
          <div className="flex items-start gap-4 mb-8">
            <Link
              href={`/family-files/${familyFileId}/kidcoms`}
              aria-label="Back to KidSpace"
              className="w-11 h-11 rounded-lg hover:bg-muted flex items-center justify-center transition-colors mt-1 flex-shrink-0"
            >
              <ChevronLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </Link>
            <div className="flex-1">
              <h1 className="text-3xl font-bold text-foreground flex items-center gap-3" style={{ fontFamily: 'var(--font-serif)' }}>
                <Settings className="h-6 w-6 text-cg-sage" aria-hidden="true" />
                KidSpace settings
              </h1>
              <p className="text-muted-foreground font-medium mt-1">{familyTitle}</p>
            </div>
            <Button onClick={handleSave} disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving settings…
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Save settings
                </>
              )}
            </Button>
          </div>

          {error && (
            <div role="alert" className="mb-6 bg-cg-error-subtle border border-cg-error-subtle rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <XCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
                <p className="text-cg-error-dark font-medium">{error}</p>
              </div>
            </div>
          )}

          {success && (
            <div role="status" className="mb-6 bg-cg-sage-subtle border border-cg-sage-subtle rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <CheckCircle className="h-5 w-5 text-cg-sage-dark flex-shrink-0" aria-hidden="true" />
                <p className="text-cg-sage-dark font-medium">{success}</p>
              </div>
            </div>
          )}

          <div className="space-y-6">

          {/* Circle Approval */}
          <div className="bg-card border border-border rounded-2xl p-6">
            <h2 className="text-lg font-bold text-foreground mb-2 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
              <Users className="h-5 w-5 text-cg-slate" aria-hidden="true" />
              Circle approval
            </h2>
            <div>
              <p className="text-sm text-muted-foreground mb-4">
                Choose whether one or both parents need to approve before a contact can communicate with your child
              </p>
              <div className="space-y-3">
                <label className="flex items-center gap-3 p-3 border border-border rounded-lg cursor-pointer hover:bg-muted/50 transition-colors">
                  <input
                    type="radio"
                    name="approval_mode"
                    checked={settings.circle_approval_mode === 'both_parents'}
                    onChange={() => setSettings({ ...settings, circle_approval_mode: 'both_parents' })}
                    className="text-cg-sage"
                  />
                  <div>
                    <p className="font-medium text-foreground">Both parents required</p>
                    <p className="text-sm text-muted-foreground">Both parents must approve each contact</p>
                  </div>
                </label>
                <label className="flex items-center gap-3 p-3 border border-border rounded-lg cursor-pointer hover:bg-muted/50 transition-colors">
                  <input
                    type="radio"
                    name="approval_mode"
                    checked={settings.circle_approval_mode === 'either_parent'}
                    onChange={() => setSettings({ ...settings, circle_approval_mode: 'either_parent' })}
                    className="text-cg-sage"
                  />
                  <div>
                    <p className="font-medium text-foreground">Either parent</p>
                    <p className="text-sm text-muted-foreground">One parent approval is sufficient</p>
                  </div>
                </label>
              </div>
            </div>
          </div>

          {/* Features */}
          <div className="bg-card border border-border rounded-2xl p-6">
            <h2 className="text-lg font-bold text-foreground mb-2 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
              <Video className="h-5 w-5 text-cg-sage" aria-hidden="true" />
              Allowed features
            </h2>
            <div>
              <p className="text-sm text-muted-foreground mb-4">
                Choose which activities your child can access in KidSpace. Disabled features won't appear in their menu.
              </p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {[
                  { key: 'video', label: 'Video calls', icon: Video },
                  { key: 'chat', label: 'Chat', icon: MessageCircle },
                  { key: 'theater', label: 'Theater', icon: Film },
                  { key: 'arcade', label: 'Arcade', icon: Gamepad2 },
                  { key: 'whiteboard', label: 'Whiteboard', icon: PenTool },
                ].map(({ key, label, icon: Icon }) => (
                  <label
                    key={key}
                    className={`flex items-center gap-3 p-4 border rounded-lg cursor-pointer transition-colors ${
                      settings.allowed_features[key as keyof typeof settings.allowed_features]
                        ? 'border-cg-sage bg-cg-sage-subtle'
                        : 'border-border hover:bg-muted/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={settings.allowed_features[key as keyof typeof settings.allowed_features]}
                      onChange={(e) => updateFeature(key as keyof typeof settings.allowed_features, e.target.checked)}
                      className="text-cg-sage rounded h-5 w-5"
                    />
                    <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    <span className="font-medium text-foreground">{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Session Limits */}
          <div className="bg-card border border-border rounded-2xl p-6">
            <h2 className="text-lg font-bold text-foreground mb-2 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
              <Clock className="h-5 w-5 text-cg-amber-dark" aria-hidden="true" />
              Session limits
            </h2>
            <div>
              <p className="text-sm text-muted-foreground mb-4">Set boundaries on how long and how often your child can use KidSpace each day</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div>
                  <label htmlFor="max-duration" className="block text-sm font-medium text-foreground mb-2">
                    Longest session (minutes)
                  </label>
                  <input
                    id="max-duration"
                    aria-describedby="max-duration-hint"
                    type="number"
                    value={settings.max_session_duration_minutes}
                    onChange={(e) => setSettings({ ...settings, max_session_duration_minutes: parseInt(e.target.value) || 60 })}
                    min={15}
                    max={180}
                    className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent"
                  />
                  <p id="max-duration-hint" className="text-sm text-muted-foreground mt-1">How long each call or session can last</p>
                </div>
                <div>
                  <label htmlFor="max-daily" className="block text-sm font-medium text-foreground mb-2">
                    Sessions per day
                  </label>
                  <input
                    id="max-daily"
                    aria-describedby="max-daily-hint"
                    type="number"
                    value={settings.max_daily_sessions}
                    onChange={(e) => setSettings({ ...settings, max_daily_sessions: parseInt(e.target.value) || 5 })}
                    min={1}
                    max={20}
                    className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent"
                  />
                  <p id="max-daily-hint" className="text-sm text-muted-foreground mt-1">Total calls your child can make per day</p>
                </div>
                <div>
                  <label htmlFor="max-participants" className="block text-sm font-medium text-foreground mb-2">
                    People per call
                  </label>
                  <input
                    id="max-participants"
                    aria-describedby="max-participants-hint"
                    type="number"
                    value={settings.max_participants_per_session}
                    onChange={(e) => setSettings({ ...settings, max_participants_per_session: parseInt(e.target.value) || 4 })}
                    min={2}
                    max={10}
                    className="w-full min-h-11 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-cg-sage focus:border-transparent"
                  />
                  <p id="max-participants-hint" className="text-sm text-muted-foreground mt-1">People who can join a single call</p>
                </div>
              </div>
            </div>
          </div>

          {/* Parental Controls */}
          <div className="bg-card border border-border rounded-2xl p-6">
            <h2 className="text-lg font-bold text-foreground mb-2 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
              <Shield className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
              Parental controls
            </h2>
            <div>
              <div className="space-y-4">
                <label className="flex items-center justify-between gap-4 p-3 border border-border rounded-lg cursor-pointer">
                  <div>
                    <p className="font-medium text-foreground">Let your child start calls</p>
                    <p className="text-sm text-muted-foreground">Children can start video calls themselves</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.allow_child_to_initiate}
                    onChange={(e) => setSettings({ ...settings, allow_child_to_initiate: e.target.checked })}
                    className="text-cg-sage rounded h-5 w-5"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 p-3 border border-border rounded-lg cursor-pointer">
                  <div>
                    <p className="font-medium text-foreground">Require a parent in calls</p>
                    <p className="text-sm text-muted-foreground">A parent must be present during calls</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.require_parent_in_call}
                    onChange={(e) => setSettings({ ...settings, require_parent_in_call: e.target.checked })}
                    className="text-cg-sage rounded h-5 w-5"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 p-3 border border-border rounded-lg cursor-pointer">
                  <div>
                    <p className="font-medium text-foreground">Record sessions</p>
                    <p className="text-sm text-muted-foreground">Automatically record all video sessions</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.record_sessions}
                    onChange={(e) => setSettings({ ...settings, record_sessions: e.target.checked })}
                    className="text-cg-sage rounded h-5 w-5"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Notifications */}
          <div className="bg-card border border-border rounded-2xl p-6">
            <h2 className="text-lg font-bold text-foreground mb-2 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
              <Bell className="h-5 w-5 text-cg-sage" aria-hidden="true" />
              Notifications
            </h2>
            <div>
              <div className="space-y-4">
                <label className="flex items-center justify-between gap-4 p-3 border border-border rounded-lg cursor-pointer">
                  <div>
                    <p className="font-medium text-foreground">Session started</p>
                    <p className="text-sm text-muted-foreground">Notify when a session begins</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notify_on_session_start}
                    onChange={(e) => setSettings({ ...settings, notify_on_session_start: e.target.checked })}
                    className="text-cg-sage rounded h-5 w-5"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 p-3 border border-border rounded-lg cursor-pointer">
                  <div>
                    <p className="font-medium text-foreground">Session ended</p>
                    <p className="text-sm text-muted-foreground">Notify when a session ends</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notify_on_session_end}
                    onChange={(e) => setSettings({ ...settings, notify_on_session_end: e.target.checked })}
                    className="text-cg-sage rounded h-5 w-5"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 p-3 border border-border rounded-lg cursor-pointer">
                  <div>
                    <p className="font-medium text-foreground">ARIA flags</p>
                    <p className="text-sm text-muted-foreground">Notify when ARIA flags a message</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notify_on_aria_flag}
                    onChange={(e) => setSettings({ ...settings, notify_on_aria_flag: e.target.checked })}
                    className="text-cg-sage rounded h-5 w-5"
                  />
                </label>
              </div>
            </div>
          </div>
          </div>
          {supervisionOn && (
            <Link
              href={`/family-files/${familyFileId}/supervision`}
              className="mt-8 flex min-h-[64px] items-center gap-3 rounded-2xl border border-border bg-card p-5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]"
            >
              <ShieldCheck className="h-6 w-6 flex-shrink-0 text-cg-sage" aria-hidden="true" />
              <span className="flex-1">
                <span className="block font-semibold text-foreground">Supervised visits</span>
                <span className="block text-sm text-muted-foreground">
                  Visit rules, call windows and visit reports
                </span>
              </span>
              <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </Link>
          )}
          {familyFileId && (
            <div className="mt-8">
              <KidSpaceMediaControls familyFileId={familyFileId} />
            </div>
          )}
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
