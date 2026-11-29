'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { usersAPI, getAccessToken } from '@/lib/api';
import { TIMEZONE_OPTIONS } from '@/lib/timezone';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { User, Mail, Phone, MapPin, Clock, CheckCircle, Download, AlertTriangle, Loader2, Trash2, ShieldCheck } from 'lucide-react';

/**
 * Account Settings Page
 *
 * Design: Clear sections for profile, contact, and address info.
 * Philosophy: "Make updating information effortless."
 */

interface ProfileFormData {
  first_name: string;
  last_name: string;
  preferred_name: string;
  phone: string;
  timezone: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  zip_code: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export default function AccountSettingsPage() {
  const { user, profile, refreshProfile } = useAuth();
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [showSuccess, setShowSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Data & Privacy state
  const [exportStatus, setExportStatus] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const [exportError, setExportError] = useState<string | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleExport() {
    setExportStatus('working');
    setExportError(null);
    try {
      const token = getAccessToken();
      const res = await fetch(`${API_BASE}/api/v1/users/me/export`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('export_failed');
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const stamp = new Date().toISOString().slice(0, 10);
      a.download = `commonground-data-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportStatus('done');
      setTimeout(() => setExportStatus('idle'), 4000);
    } catch {
      setExportError("We couldn't prepare your data. Try again in a moment.");
      setExportStatus('error');
    }
  }

  async function handleRequestDeletion() {
    setDeleteStatus('working');
    setDeleteError(null);
    try {
      const token = getAccessToken();
      const res = await fetch(`${API_BASE}/api/v1/users/request-deletion`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          typeof body?.detail === 'string' && body.detail
            ? body.detail
            : "We couldn't schedule the deletion. Try again, or contact support."
        );
      }
      setDeleteStatus('done');
    } catch (err: unknown) {
      setDeleteError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't schedule the deletion. Try again, or contact support."
      );
      setDeleteStatus('error');
    }
  }

  const [formData, setFormData] = useState<ProfileFormData>({
    first_name: '',
    last_name: '',
    preferred_name: '',
    phone: '',
    timezone: 'America/Los_Angeles',
    address_line1: '',
    address_line2: '',
    city: '',
    state: '',
    zip_code: '',
  });

  // Load profile data on mount
  useEffect(() => {
    const loadProfile = async () => {
      try {
        setIsLoading(true);
        // If we already have profile in context, use it
        if (profile) {
          setFormData({
            first_name: profile.first_name || '',
            last_name: profile.last_name || '',
            preferred_name: profile.preferred_name || '',
            phone: profile.phone || '',
            timezone: profile.timezone || 'America/Los_Angeles',
            address_line1: profile.address_line1 || '',
            address_line2: profile.address_line2 || '',
            city: profile.city || '',
            state: profile.state || '',
            zip_code: profile.zip_code || '',
          });
        } else if (user) {
          // Fallback to user data if no profile
          setFormData((prev) => ({
            ...prev,
            first_name: user.first_name || '',
            last_name: user.last_name || '',
          }));
        }
      } catch (err) {
        console.error('Failed to load profile:', err);
      } finally {
        setIsLoading(false);
      }
    };

    loadProfile();
  }, [user, profile]);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setShowSuccess(false);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    setShowSuccess(false);

    try {
      // Call the profile update API
      await usersAPI.updateProfile({
        first_name: formData.first_name || undefined,
        last_name: formData.last_name || undefined,
        preferred_name: formData.preferred_name || undefined,
        phone: formData.phone || undefined,
        timezone: formData.timezone,
        address_line1: formData.address_line1 || undefined,
        address_line2: formData.address_line2 || undefined,
        city: formData.city || undefined,
        state: formData.state || undefined,
        zip_code: formData.zip_code || undefined,
      });

      // Refresh the profile in auth context so timezone updates everywhere
      await refreshProfile();

      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save profile:', err);
      setError("We couldn't save your changes. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header - matches app design system */}
      <div className="flex items-center gap-3">
        <User className="w-6 h-6 text-cg-slate" aria-hidden="true" />
        <div>
          <h2 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Account settings
          </h2>
          <p className="text-sm text-muted-foreground font-medium">
            Manage your profile and contact information
          </p>
        </div>
      </div>

      {/* Success Alert */}
      {showSuccess && (
        <Alert role="status" className="bg-cg-sage-subtle dark:bg-foreground/20 border-cg-sage-subtle dark:border-foreground/40 rounded-2xl">
          <CheckCircle className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
          <AlertDescription className="text-cg-sage-dark font-medium">
            Changes saved.
          </AlertDescription>
        </Alert>
      )}

      {/* Error Alert */}
      {error && (
        <Alert variant="destructive" className="rounded-2xl">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Profile Information */}
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
              <User className="h-5 w-5 text-cg-slate" aria-hidden="true" />
              Profile information
            </CardTitle>
            <CardDescription className="font-medium">
              Your name as it appears throughout the app
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="first_name">First name</Label>
                <Input
                  id="first_name"
                  name="first_name"
                  value={formData.first_name}
                  onChange={handleChange}
                  placeholder="Enter your first name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="last_name">Last name</Label>
                <Input
                  id="last_name"
                  name="last_name"
                  value={formData.last_name}
                  onChange={handleChange}
                  placeholder="Enter your last name"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="preferred_name">
                Preferred name{' '}
                <span className="text-muted-foreground font-normal">
                  (optional)
                </span>
              </Label>
              <Input
                id="preferred_name"
                name="preferred_name"
                value={formData.preferred_name}
                onChange={handleChange}
                placeholder="What should we call you?"
                aria-describedby="preferred_name_hint"
              />
              <p id="preferred_name_hint" className="text-sm text-muted-foreground">
                This is how you&apos;ll be greeted in the app
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Contact Information */}
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
              <Mail className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
              Contact information
            </CardTitle>
            <CardDescription className="font-medium">
              How we can reach you for important updates
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email address</Label>
              <Input autoComplete="email"
                id="email"
                type="email"
                value={user?.email || ''}
                disabled
                className="bg-muted"
                aria-describedby="email_hint"
              />
              <p id="email_hint" className="text-sm text-muted-foreground">
                Contact support to change your email address
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="phone">
                Phone number{' '}
                <span className="text-muted-foreground font-normal">
                  (optional)
                </span>
              </Label>
              <Input autoComplete="tel"
                id="phone"
                name="phone"
                type="tel"
                value={formData.phone}
                onChange={handleChange}
                placeholder="(555) 123-4567"
                aria-describedby="phone_hint"
              />
              <p id="phone_hint" className="text-sm text-muted-foreground">
                For text reminders about handoffs and court dates
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="timezone">
                <span className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  Time zone
                </span>
              </Label>
              <select
                id="timezone"
                name="timezone"
                value={formData.timezone}
                onChange={handleChange}
                aria-describedby="timezone_hint"
                className="flex h-11 w-full rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-medium focus:border-[var(--portal-primary)] focus:outline-none focus:ring-0 transition-colors"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
              <p id="timezone_hint" className="text-sm text-muted-foreground">
                All schedule times show in this time zone
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Address Information */}
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
              <MapPin className="h-5 w-5 text-cg-amber-dark" aria-hidden="true" />
              Address
            </CardTitle>
            <CardDescription className="font-medium">
              Used for court forms and default handoff locations
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="address_line1">Street address</Label>
              <Input
                id="address_line1"
                name="address_line1"
                value={formData.address_line1}
                onChange={handleChange}
                placeholder="123 Main Street"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="address_line2">
                Apartment, suite, etc.{' '}
                <span className="text-muted-foreground font-normal">
                  (optional)
                </span>
              </Label>
              <Input
                id="address_line2"
                name="address_line2"
                value={formData.address_line2}
                onChange={handleChange}
                placeholder="Apt 4B"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-6">
              <div className="space-y-2 sm:col-span-3">
                <Label htmlFor="city">City</Label>
                <Input
                  id="city"
                  name="city"
                  value={formData.city}
                  onChange={handleChange}
                  placeholder="Los Angeles"
                />
              </div>
              <div className="space-y-2 sm:col-span-1">
                <Label htmlFor="state">State</Label>
                <Input
                  id="state"
                  name="state"
                  value={formData.state}
                  onChange={handleChange}
                  placeholder="CA"
                  maxLength={2}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="zip_code">ZIP code</Label>
                <Input
                  id="zip_code"
                  name="zip_code"
                  value={formData.zip_code}
                  onChange={handleChange}
                  placeholder="90001"
                  maxLength={10}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Save Button */}
        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              // Reset to profile data
              if (profile) {
                setFormData({
                  first_name: profile.first_name || '',
                  last_name: profile.last_name || '',
                  preferred_name: profile.preferred_name || '',
                  phone: profile.phone || '',
                  timezone: profile.timezone || 'America/Los_Angeles',
                  address_line1: profile.address_line1 || '',
                  address_line2: profile.address_line2 || '',
                  city: profile.city || '',
                  state: profile.state || '',
                  zip_code: profile.zip_code || '',
                });
              } else if (user) {
                setFormData({
                  first_name: user.first_name || '',
                  last_name: user.last_name || '',
                  preferred_name: '',
                  phone: '',
                  timezone: 'America/Los_Angeles',
                  address_line1: '',
                  address_line2: '',
                  city: '',
                  state: '',
                  zip_code: '',
                });
              }
              setError(null);
              setShowSuccess(false);
            }}
          >
            Discard changes
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Saving…
              </>
            ) : (
              'Save changes'
            )}
          </Button>
        </div>
      </form>

      {/* Data & Privacy */}
      <Card className="border-2 border-border rounded-2xl">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
              <ShieldCheck className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Data and privacy
          </CardTitle>
          <CardDescription className="font-medium">
            Your data belongs to you. Download a copy anytime — or delete your account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Export */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border-2 border-border bg-card">
            <div className="flex-1">
              <p className="font-bold text-foreground">Download my data</p>
              <p className="text-sm text-muted-foreground font-medium">
                Get a JSON file with your profile, agreements, messages, schedules, and financial records.
              </p>
              {exportStatus === 'done' && (
                <p className="text-sm text-cg-sage-dark font-semibold mt-1.5" role="status">
                  Download started. Check your browser&apos;s downloads folder.
                </p>
              )}
              {exportStatus === 'error' && exportError && (
                <p className="text-sm text-cg-error font-semibold mt-1.5" role="alert">{exportError}</p>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={handleExport}
              disabled={exportStatus === 'working'}
              className="shrink-0 text-[var(--portal-primary)]"
            >
              {exportStatus === 'working' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Preparing your data…
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download my data
                </>
              )}
            </Button>
          </div>

          {/* Delete */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border-2 border-cg-amber-subtle bg-cg-amber-subtle/40">
            <div className="flex-1">
              <p className="font-bold text-foreground">Delete my account</p>
              <p className="text-sm text-cg-amber-dark font-medium">
                Schedules your account for deletion in 30 days. You can cancel by contacting
                support before then. This is permanent once the grace period ends.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeleteModalOpen(true);
                setDeleteStatus('idle');
                setDeleteConfirmText('');
                setDeleteError(null);
              }}
              className="shrink-0 bg-card border-cg-amber text-cg-amber-dark hover:bg-cg-amber-subtle hover:border-cg-amber"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete account
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Delete confirmation dialog */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open && deleteStatus === 'working') return;
          setDeleteModalOpen(open);
        }}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden gap-0">
          <DialogHeader className="bg-cg-amber-subtle border-b-2 border-cg-amber-subtle p-5 flex-row items-start gap-3 space-y-0 text-left">
            <AlertTriangle className="h-6 w-6 text-cg-amber-dark flex-shrink-0" aria-hidden="true" />
            <div>
              <DialogTitle className="text-lg font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                Delete your CommonGround account?
              </DialogTitle>
              <DialogDescription className="text-sm text-cg-amber-dark mt-1 font-medium">
                Your account will be scheduled for deletion on a 30-day timer.
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="p-5 space-y-4">
            {deleteStatus === 'done' ? (
              <div className="flex flex-col items-center gap-3 py-4" role="status">
                <CheckCircle className="h-12 w-12 text-cg-sage" aria-hidden="true" />
                <p className="font-bold text-foreground text-center">Deletion scheduled</p>
                <p className="text-sm text-muted-foreground text-center">
                  We&apos;ve sent a confirmation email. Your data will be removed in 30 days
                  unless you contact support to cancel.
                </p>
                <Button type="button" variant="outline" className="mt-2" onClick={() => setDeleteModalOpen(false)}>
                  Close
                </Button>
              </div>
            ) : (
              <>
                <div className="text-sm text-foreground space-y-2">
                  <p className="font-semibold">What happens next:</p>
                  <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                    <li>We email you a confirmation with the exact deletion date.</li>
                    <li>The other parent keeps access to shared family-file records.</li>
                    <li>Court-ordered audit logs are retained per legal requirement.</li>
                    <li>You can cancel by emailing support within 30 days.</li>
                  </ul>
                </div>

                <div>
                  <Label htmlFor="delete_confirm" className="text-sm font-semibold text-foreground">
                    Type <span className="font-mono text-cg-amber-dark">DELETE</span> to confirm
                  </Label>
                  <Input
                    id="delete_confirm"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="DELETE"
                    className="mt-1.5"
                    disabled={deleteStatus === 'working'}
                    autoComplete="off"
                  />
                </div>

                {deleteError && (
                  <p className="text-sm text-cg-error font-medium" role="alert">{deleteError}</p>
                )}

                <DialogFooter className="gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDeleteModalOpen(false)}
                    disabled={deleteStatus === 'working'}
                  >
                    Keep my account
                  </Button>
                  <Button
                    type="button"
                    variant="warning"
                    onClick={handleRequestDeletion}
                    disabled={deleteConfirmText !== 'DELETE' || deleteStatus === 'working'}
                  >
                    {deleteStatus === 'working' ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Scheduling deletion…
                      </>
                    ) : (
                      <>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        Schedule deletion
                      </>
                    )}
                  </Button>
                </DialogFooter>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
