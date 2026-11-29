'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { usersAPI } from '@/lib/api';
import {
  listMFAFactors,
  enrollMFA,
  verifyMFA,
  unenrollMFA,
} from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import {
  Lock,
  Shield,
  Smartphone,
  Monitor,
  LogOut,
  CheckCircle,
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  X,
  Mail,
} from 'lucide-react';

/**
 * Security Settings Page
 *
 * Design: Clear sections for password, 2FA, and session management.
 * Philosophy: "Security should be accessible, not intimidating."
 */

interface ActiveSession {
  id: string;
  device: string;
  location: string;
  lastActive: string;
  isCurrent: boolean;
}

// Mock active sessions
const mockSessions: ActiveSession[] = [
  {
    id: '1',
    device: 'Chrome on MacOS',
    location: 'Los Angeles, CA',
    lastActive: 'Now',
    isCurrent: true,
  },
  {
    id: '2',
    device: 'Safari on iPhone',
    location: 'Los Angeles, CA',
    lastActive: '2 hours ago',
    isCurrent: false,
  },
];

// MFA enrollment state
interface MFAEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
}

/** Pull a readable message out of an API or Supabase error, or use the fallback. */
function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object') {
    const e = err as { data?: { detail?: unknown }; message?: unknown };
    if (typeof e.data?.detail === 'string' && e.data.detail) return e.data.detail;
    if (typeof e.message === 'string' && e.message) return e.message;
  }
  return fallback;
}

interface MFAFactor {
  id: string;
  friendly_name?: string;
  factor_type: string;
  status: string;
}

export default function SecuritySettingsPage() {
  const { user, logout } = useAuth();
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  // MFA state
  const [mfaFactors, setMfaFactors] = useState<MFAFactor[]>([]);
  const [mfaLoading, setMfaLoading] = useState(true);
  const [mfaEnrollment, setMfaEnrollment] = useState<MFAEnrollment | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaProcessing, setMfaProcessing] = useState(false);

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const [sessions] = useState<ActiveSession[]>(mockSessions);

  // Check if MFA is enabled (has verified TOTP factor)
  const twoFactorEnabled = mfaFactors.some(
    (f) => f.factor_type === 'totp' && f.status === 'verified'
  );

  // Load MFA factors on mount
  useEffect(() => {
    const loadMFAFactors = async () => {
      try {
        const { totp } = await listMFAFactors();
        setMfaFactors(totp || []);
      } catch (err) {
        console.error('Failed to load MFA factors:', err);
      } finally {
        setMfaLoading(false);
      }
    };

    loadMFAFactors();
  }, []);

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPasswordForm((prev) => ({ ...prev, [name]: value }));
    setError(null);
    setShowSuccess(false);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validation
    if (!passwordForm.currentPassword) {
      setError('Enter your current password.');
      return;
    }

    if (passwordForm.newPassword.length < 8) {
      setError('Use at least 8 characters for your new password.');
      return;
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError("The new passwords don't match. Type them again.");
      return;
    }

    setIsSaving(true);

    try {
      await usersAPI.changePassword(
        passwordForm.currentPassword,
        passwordForm.newPassword
      );

      setShowSuccess(true);
      setPasswordForm({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      });
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (err: unknown) {
      setError(errorMessage(err, "We couldn't change your password. Check your current password and try again."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogoutAllDevices = async () => {
    if (!confirm('This will sign you out of all devices including this one. Continue?')) {
      return;
    }

    try {
      // In production, this would call the logout all sessions API
      await new Promise((resolve) => setTimeout(resolve, 500));

      // TODO: Implement actual API call
      // await usersAPI.logoutAllSessions();

      logout();
    } catch (err) {
      setError("We couldn't sign you out everywhere. Try again.");
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      // In production, this would call the revoke session API
      await new Promise((resolve) => setTimeout(resolve, 500));

      // TODO: Implement actual API call
      // await usersAPI.revokeSession(sessionId);

      // Refresh sessions list
    } catch (err) {
      setError("We couldn't sign out that device. Try again.");
    }
  };

  // Start MFA enrollment
  const handleEnableMFA = async () => {
    setMfaError(null);
    setMfaProcessing(true);

    try {
      const enrollment = await enrollMFA('Authenticator App');
      setMfaEnrollment({
        factorId: enrollment.id,
        qrCode: enrollment.totp.qr_code,
        secret: enrollment.totp.secret,
      });
    } catch (err: unknown) {
      setMfaError(errorMessage(err, "We couldn't start two-factor setup. Try again."));
    } finally {
      setMfaProcessing(false);
    }
  };

  // Verify MFA code and complete enrollment
  const handleVerifyMFA = async () => {
    if (!mfaEnrollment || !mfaCode) return;

    setMfaError(null);
    setMfaProcessing(true);

    try {
      await verifyMFA(mfaEnrollment.factorId, mfaCode);

      // Refresh factors list
      const { totp } = await listMFAFactors();
      setMfaFactors(totp || []);

      // Clear enrollment state
      setMfaEnrollment(null);
      setMfaCode('');
    } catch (err: unknown) {
      setMfaError(errorMessage(err, "That code didn't match. Enter the newest 6-digit code from your app."));
    } finally {
      setMfaProcessing(false);
    }
  };

  // Cancel MFA enrollment
  const handleCancelMFA = () => {
    setMfaEnrollment(null);
    setMfaCode('');
    setMfaError(null);
  };

  // Disable MFA
  const handleDisableMFA = async () => {
    const verifiedFactor = mfaFactors.find(
      (f) => f.factor_type === 'totp' && f.status === 'verified'
    );
    if (!verifiedFactor) return;

    if (!confirm('Turn off two-factor authentication? Your account will be easier to break into.')) {
      return;
    }

    setMfaError(null);
    setMfaProcessing(true);

    try {
      await unenrollMFA(verifiedFactor.id);

      // Refresh factors list
      const { totp } = await listMFAFactors();
      setMfaFactors(totp || []);
    } catch (err: unknown) {
      setMfaError(errorMessage(err, "We couldn't turn off two-factor authentication. Try again."));
    } finally {
      setMfaProcessing(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Page Header - matches app design system */}
      <div className="flex items-center gap-3">
        <Shield className="w-6 h-6 text-cg-slate" aria-hidden="true" />
        <div>
          <h2 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Security settings
          </h2>
          <p className="text-sm text-muted-foreground font-medium">
            Manage your password and account security
          </p>
        </div>
      </div>

      {/* Success Alert */}
      {showSuccess && (
        <Alert role="status" className="bg-cg-sage-subtle border-2 border-cg-sage/20 rounded-2xl">
          <CheckCircle className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
          <AlertDescription className="text-cg-sage-dark font-semibold">
            Password changed.
          </AlertDescription>
        </Alert>
      )}

      {/* Error Alert */}
      {error && (
        <Alert variant="destructive" role="alert" className="border-2 rounded-2xl">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          <AlertDescription className="font-semibold">{error}</AlertDescription>
        </Alert>
      )}

      {/* Change Password */}
      <Card className="border-2 border-border rounded-2xl">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
            <Lock className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
            Change password
          </CardTitle>
          <CardDescription className="font-medium">
            Choose a strong password to keep your account secure
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="currentPassword">Current password</Label>
              <div className="relative">
                <Input
                  id="currentPassword"
                  autoComplete="current-password"
                  name="currentPassword"
                  type={showCurrentPassword ? 'text' : 'password'}
                  value={passwordForm.currentPassword}
                  onChange={handlePasswordChange}
                  placeholder="Enter your current password"
                />
                <button aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                  type="button"
                  onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                  className="absolute right-0 top-1/2 -translate-y-1/2 h-11 w-11 inline-flex items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showCurrentPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="newPassword">New password</Label>
              <div className="relative">
                <Input
                  id="newPassword"
                  autoComplete="new-password"
                  aria-describedby="newPasswordHint"
                  name="newPassword"
                  type={showNewPassword ? 'text' : 'password'}
                  value={passwordForm.newPassword}
                  onChange={handlePasswordChange}
                  placeholder="Enter your new password"
                />
                <button aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-0 top-1/2 -translate-y-1/2 h-11 w-11 inline-flex items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p id="newPasswordHint" className="text-sm text-muted-foreground">
                Must be at least 8 characters with a mix of letters and numbers
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirmPassword">Confirm new password</Label>
              <Input autoComplete="new-password"
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                value={passwordForm.confirmPassword}
                onChange={handlePasswordChange}
                placeholder="Confirm your new password"
              />
            </div>

            <Button type="submit" disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  Changing password…
                </>
              ) : (
                'Change password'
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Two-Factor Authentication */}
      <Card className="border-2 border-border rounded-2xl">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
            <Shield className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Two-factor authentication
          </CardTitle>
          <CardDescription className="font-medium">
            Add an extra layer of security to your account
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* MFA Error */}
          {mfaError && (
            <Alert variant="destructive" role="alert">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertDescription>{mfaError}</AlertDescription>
            </Alert>
          )}

          {/* Loading state */}
          {mfaLoading ? (
            <div className="flex items-center justify-center gap-2 py-4 text-muted-foreground" role="status">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
              <span>Loading two-factor settings…</span>
            </div>
          ) : mfaEnrollment ? (
            /* Enrollment flow - show QR code */
            <div className="space-y-4">
              <div className="text-center">
                <p className="font-medium mb-2">
                  Scan this QR code with your authenticator app
                </p>
                <div className="flex justify-center mb-4">
                  <img
                    src={mfaEnrollment.qrCode}
                    alt="QR Code for authenticator app"
                    className="w-48 h-48 border rounded-lg"
                  />
                </div>
                <p className="text-sm text-muted-foreground mb-2">
                  Or enter this code manually:
                </p>
                <code className="bg-muted px-3 py-1 rounded text-sm font-mono">
                  {mfaEnrollment.secret}
                </code>
              </div>

              <div className="space-y-2">
                <Label htmlFor="mfaCode">Enter verification code</Label>
                <Input
                  autoComplete="one-time-code"
                  id="mfaCode"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="text-center text-lg tracking-widest"
                />
              </div>

              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={handleCancelMFA}
                  disabled={mfaProcessing}
                  className="flex-1"
                >
                  <X className="h-4 w-4 mr-2" aria-hidden="true" />
                  Cancel setup
                </Button>
                <Button
                  onClick={handleVerifyMFA}
                  disabled={mfaProcessing || mfaCode.length !== 6}
                  className="flex-1"
                >
                  {mfaProcessing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                      Verifying…
                    </>
                  ) : (
                    <>
                      <CheckCircle className="h-4 w-4 mr-2" aria-hidden="true" />
                      Verify and turn on
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : (
            /* Normal state - show enable/disable */
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Smartphone className="h-5 w-5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-medium">Authenticator app</p>
                  <p className="text-sm text-muted-foreground">
                    Use an app like Google Authenticator or Authy
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Badge variant={twoFactorEnabled ? 'success' : 'outline'}>
                  {twoFactorEnabled ? 'On' : 'Off'}
                </Badge>
                <Button
                  variant="outline"
                  onClick={twoFactorEnabled ? handleDisableMFA : handleEnableMFA}
                  disabled={mfaProcessing}
                >
                  {mfaProcessing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span className="sr-only">Working…</span>
                    </>
                  ) : twoFactorEnabled ? (
                    'Turn off two-factor'
                  ) : (
                    'Turn on two-factor'
                  )}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Active Sessions */}
      <Card className="border-2 border-border rounded-2xl">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
            <Monitor className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Active sessions
          </CardTitle>
          <CardDescription className="font-medium">
            Devices where you're currently signed in
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex items-center justify-between py-3 border-b border-border last:border-0"
              >
                <div className="flex items-center gap-3">
                  <Monitor className="h-5 w-5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-bold text-foreground flex items-center gap-2">
                      {session.device}
                      {session.isCurrent && (
                        <Badge variant="default" size="sm">
                          Current
                        </Badge>
                      )}
                    </p>
                    <p className="text-sm text-muted-foreground font-medium">
                      {session.location} • {session.lastActive}
                    </p>
                  </div>
                </div>
                {!session.isCurrent && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRevokeSession(session.id)}
                    aria-label={`Sign out ${session.device}`}
                  >
                    Sign out
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="mt-4 pt-4 border-t border-border">
            <Button
              variant="destructive"
              onClick={handleLogoutAllDevices}
              className="w-full sm:w-auto"
            >
              <LogOut className="h-4 w-4 mr-2" aria-hidden="true" />
              Sign out of all devices
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Account Email */}
      <Card className="border-2 border-border rounded-2xl">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-3 text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
            <Mail className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Account email
          </CardTitle>
          <CardDescription className="font-medium">
            The email address associated with your account
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold text-foreground">{user?.email}</p>
              <p className="text-sm text-muted-foreground font-medium">
                Contact support to change your email address
              </p>
            </div>
            <Badge variant="success">Verified</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
