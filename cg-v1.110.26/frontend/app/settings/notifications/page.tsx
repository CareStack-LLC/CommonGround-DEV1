'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Mail,
  Smartphone,
  MessageSquare,
  Calendar,
  FileText,
  Wallet,
  ArrowLeftRight,
  Baby,
  Megaphone,
  Sparkles,
  CheckCircle,
  Bell,
  BellOff,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { usersAPI, NotificationPreferences } from '@/lib/api';
import { usePushNotifications } from '@/hooks/usePushNotifications';

/**
 * Notification Settings Page
 *
 * Design: Toggle switches grouped by category.
 * Philosophy: "Give users control without overwhelming them."
 */

interface NotificationCategory {
  id: string;
  name: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  emailKey: keyof NotificationPreferences;
  pushKey: keyof NotificationPreferences;
}

const notificationCategories: NotificationCategory[] = [
  {
    id: 'messages',
    name: 'Messages',
    description: 'When the other parent sends you a message',
    icon: MessageSquare,
    emailKey: 'email_messages',
    pushKey: 'push_messages',
  },
  {
    id: 'schedule',
    name: 'Schedule and swaps',
    description: 'When events change or a schedule swap needs your answer',
    icon: Calendar,
    emailKey: 'email_schedule',
    pushKey: 'push_schedule',
  },
  {
    id: 'exchanges',
    name: 'Exchanges and handoffs',
    description: 'Reminders and updates for custody exchanges',
    icon: ArrowLeftRight,
    emailKey: 'email_exchanges',
    pushKey: 'push_exchanges',
  },
  {
    id: 'payments',
    name: 'ClearFund',
    description: 'Expenses to approve, payments to confirm, and what is due',
    icon: Wallet,
    emailKey: 'email_payments',
    pushKey: 'push_payments',
  },
  {
    id: 'agreements',
    name: 'Agreements',
    description: 'When agreements need your review or are signed',
    icon: FileText,
    emailKey: 'email_agreements',
    pushKey: 'push_agreements',
  },
  {
    id: 'kidspace',
    name: 'KidSpace and your child',
    description: 'Messages and calls from your child, their circle, chores and rewards',
    icon: Baby,
    emailKey: 'email_kidspace',
    pushKey: 'push_kidspace',
  },
  {
    id: 'aria',
    name: 'ARIA weekly digest',
    description: 'Your weekly summary and communication tips',
    icon: Sparkles,
    emailKey: 'email_aria',
    pushKey: 'push_aria',
  },
  {
    id: 'marketing',
    name: 'News and offers',
    description: 'Product news and offers from CommonGround',
    icon: Megaphone,
    emailKey: 'email_marketing',
    pushKey: 'push_marketing',
  },
];

const defaultPreferences: NotificationPreferences = {
  email_messages: true,
  email_schedule: true,
  email_exchanges: true,
  email_payments: true,
  email_agreements: true,
  email_kidspace: true,
  email_aria: true,
  email_marketing: false,
  push_messages: true,
  push_schedule: true,
  push_exchanges: true,
  push_payments: true,
  push_agreements: true,
  push_kidspace: true,
  push_aria: true,
  push_marketing: false,
};

// Toggle Switch Component
function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`
        relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full
        border-2 transition-colors duration-200 ease-in-out
        after:absolute after:-inset-[10px] after:content-['']
        focus:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2
        ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
        ${checked
          ? 'bg-cg-sage border-cg-sage'
          : 'bg-muted-foreground/60 border-muted-foreground/60'
        }
      `}
    >
      <span
        className={`
          pointer-events-none inline-block h-5 w-5 transform rounded-full
          bg-white ring-0 transition duration-200 ease-in-out
          ${checked ? 'translate-x-5' : 'translate-x-0'}
        `}
      />
    </button>
  );
}

export default function NotificationSettingsPage() {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreferences>(defaultPreferences);
  const [hasChanges, setHasChanges] = useState(false);

  // Push notifications hook
  const {
    isSupported: pushSupported,
    isSubscribed: pushSubscribed,
    permission: pushPermission,
    isLoading: pushLoading,
    subscribe: subscribePush,
    unsubscribe: unsubscribePush,
  } = usePushNotifications();

  // Fetch current preferences on mount
  useEffect(() => {
    const fetchPreferences = async () => {
      try {
        const data = await usersAPI.getNotificationPreferences();
        setPreferences(data);
        setError(null);
      } catch (err) {
        console.error('Failed to fetch notification preferences:', err);
        setError("We couldn't load your notification settings. Refresh the page to try again.");
      } finally {
        setIsLoading(false);
      }
    };

    fetchPreferences();
  }, []);

  const handleToggle = (key: keyof NotificationPreferences, value: boolean) => {
    setPreferences((prev) => ({ ...prev, [key]: value }));
    setShowSuccess(false);
    setHasChanges(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);

    try {
      await usersAPI.updateNotificationPreferences(preferences);
      setShowSuccess(true);
      setHasChanges(false);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save notification preferences:', err);
      setError("We couldn't save your notification settings. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  // Quick actions
  const enableAll = () => {
    const allEnabled = Object.keys(preferences).reduce((acc, key) => ({
      ...acc,
      [key]: true,
    }), {} as NotificationPreferences);
    setPreferences(allEnabled);
    setShowSuccess(false);
    setHasChanges(true);
  };

  const disableAll = () => {
    const allDisabled = Object.keys(preferences).reduce((acc, key) => ({
      ...acc,
      [key]: false,
    }), {} as NotificationPreferences);
    setPreferences(allDisabled);
    setShowSuccess(false);
    setHasChanges(true);
  };

  // Handle push notification toggle
  const handlePushToggle = async () => {
    if (pushSubscribed) {
      await unsubscribePush();
    } else {
      await subscribePush();
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <div className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" aria-hidden="true" />
          <p className="mt-4 text-muted-foreground font-medium" role="status">Loading your notification settings…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header - matches app design system */}
      <div className="flex items-center gap-3">
        <Bell className="w-6 h-6 text-cg-amber-dark" aria-hidden="true" />
        <div>
          <h2 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
            Notification settings
          </h2>
          <p className="text-sm text-muted-foreground font-medium">
            Choose how you want to be notified about important updates
          </p>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <Alert role="alert" className="bg-destructive/10 border-destructive/20 rounded-2xl">
          <AlertCircle className="h-4 w-4 text-cg-error" aria-hidden="true" />
          <AlertDescription className="text-cg-error font-medium">
            {error}
          </AlertDescription>
        </Alert>
      )}

      {/* Success Alert */}
      {showSuccess && (
        <Alert role="status" className="bg-cg-sage-subtle dark:bg-foreground/20 border-cg-sage-subtle dark:border-foreground/40 rounded-2xl">
          <CheckCircle className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
          <AlertDescription className="text-cg-sage-dark font-medium">
            Notification settings saved.
          </AlertDescription>
        </Alert>
      )}

      {/* Push Notifications Status */}
      {pushSupported && (
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg flex items-center gap-3 font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
              {pushSubscribed ? (
                <Bell className="h-5 w-5 text-[var(--portal-primary)]" aria-hidden="true" />
              ) : (
                <BellOff className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              )}
              Browser push notifications
            </CardTitle>
            <CardDescription className="font-medium">
              {pushSubscribed
                ? 'Push notifications are enabled for this browser'
                : pushPermission === 'denied'
                ? 'Push notifications are blocked in this browser. Turn them on in your browser settings.'
                : 'Turn on push notifications to get alerts right away'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant={pushSubscribed ? 'outline' : 'default'}
              onClick={handlePushToggle}
              disabled={pushLoading || pushPermission === 'denied'}
            >
              {pushLoading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  {pushSubscribed ? 'Turning off…' : 'Turning on…'}
                </>
              ) : pushSubscribed ? (
                'Turn off push notifications'
              ) : (
                'Turn on push notifications'
              )}
            </Button>
            {pushPermission === 'denied' && (
              <p className="text-sm text-muted-foreground mt-2">
                To turn them on, select the lock icon in your browser&apos;s address bar and allow notifications.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Quick Actions */}
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
              Quick actions
            </CardTitle>
            <CardDescription className="font-medium">
              Turn every notification on or off at once
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex gap-3">
              <Button type="button" variant="outline" onClick={enableAll}>
                Turn all on
              </Button>
              <Button type="button" variant="outline" onClick={disableAll}>
                Turn all off
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Notification Categories */}
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
                  Notification types
                </CardTitle>
                <CardDescription className="font-medium">
                  Choose which notifications you'd like to receive
                </CardDescription>
              </div>
              <div className="hidden sm:flex gap-8 text-sm font-bold text-muted-foreground">
                <div className="flex items-center gap-2 w-16 justify-center">
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  Email
                </div>
                <div className="flex items-center gap-2 w-16 justify-center">
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  Push
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="divide-y divide-border">
              {notificationCategories.map((category) => {
                const Icon = category.icon;
                return (
                  <div
                    key={category.id}
                    className="py-4 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <Icon className="h-5 w-5 mt-0.5 flex-shrink-0 text-[var(--portal-primary)]" aria-hidden="true" />
                        <div>
                          <p className="text-sm font-bold text-foreground">
                            {category.name}
                          </p>
                          <p className="text-sm text-muted-foreground font-medium">
                            {category.description}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-8">
                        {/* Email Toggle */}
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-sm text-muted-foreground sm:hidden" aria-hidden="true">
                            Email
                          </span>
                          <Toggle
                            checked={preferences[category.emailKey] as boolean}
                            onChange={(value) =>
                              handleToggle(category.emailKey, value)
                            }
                            label={`Email notifications for ${category.name}`}
                          />
                        </div>
                        {/* Push Toggle */}
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-sm text-muted-foreground sm:hidden" aria-hidden="true">
                            Push
                          </span>
                          <Toggle
                            checked={preferences[category.pushKey] as boolean}
                            onChange={(value) =>
                              handleToggle(category.pushKey, value)
                            }
                            label={`Push notifications for ${category.name}`}
                            disabled={!pushSubscribed}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Info Card */}
        <Card className="bg-muted border-2 border-border rounded-2xl">
          <CardContent className="py-4">
            <p className="text-sm text-muted-foreground font-medium">
              <strong className="text-foreground">Note:</strong> If your child
              uses the help button in KidSpace, you are always alerted by
              email and push, whatever you choose here.
            </p>
          </CardContent>
        </Card>

        {/* Save Button */}
        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setPreferences(defaultPreferences);
              setHasChanges(true);
            }}
          >
            Reset to defaults
          </Button>
          <Button type="submit" disabled={isSaving || !hasChanges}>
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                Saving…
              </>
            ) : (
              'Save notification settings'
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
