'use client';

import Link from 'next/link';
import { User, Bell, Shield, CreditCard, FileText, ArrowRight, HelpCircle } from 'lucide-react';

/**
 * Settings Hub Page
 *
 * Overview of all settings categories with card-based navigation.
 * Design: Professional, trustworthy, and accessible.
 */

interface SettingCard {
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  path: string;
  iconColor: string;
}

const settingCards: SettingCard[] = [
  {
    title: 'Account',
    description: 'Manage your profile, personal information, and account preferences',
    icon: User,
    path: '/settings/account',
    iconColor: 'text-cg-slate',
  },
  {
    title: 'Billing',
    description: 'View and manage your subscription, payment methods, and invoices',
    icon: CreditCard,
    path: '/settings/billing',
    iconColor: 'text-cg-sage-dark',
  },
  {
    title: 'Notifications',
    description: 'Configure email alerts, push notifications, and communication preferences',
    icon: Bell,
    path: '/settings/notifications',
    iconColor: 'text-cg-amber-dark',
  },
  {
    title: 'Security',
    description: 'Update your password, enable two-factor authentication, and review login activity',
    icon: Shield,
    path: '/settings/security',
    iconColor: 'text-cg-slate',
  },
  {
    title: 'Reports',
    description: 'Generate court documentation, export data, and access compliance reports',
    icon: FileText,
    path: '/settings/reports',
    iconColor: 'text-[var(--portal-primary)]',
  },
];

export default function SettingsPage() {
  return (
    <div className="space-y-8">
      {/* Settings Cards Grid */}
      <div className="grid gap-6 md:grid-cols-2">
        {settingCards.map((card) => {
          const Icon = card.icon;

          return (
            <Link
              key={card.path}
              href={card.path}
              className="group block text-left bg-card rounded-2xl p-8 border-2 border-border
                hover:border-[var(--portal-primary)]/30 transition-colors duration-300
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)] focus-visible:ring-offset-2"
            >
              <div className="flex items-start justify-between gap-4 mb-5">
                <Icon className={`h-7 w-7 ${card.iconColor}`} aria-hidden="true" />

                <ArrowRight className="h-6 w-6 text-muted-foreground group-hover:text-[var(--portal-primary)]
                  group-hover:translate-x-1 transition-all duration-300" aria-hidden="true" />
              </div>

              <h3 className="text-xl font-bold text-foreground mb-3 group-hover:text-[var(--portal-primary)]
                transition-colors duration-300" style={{ fontFamily: 'var(--font-serif)' }}>
                {card.title}
              </h3>

              <p className="text-sm text-muted-foreground leading-relaxed font-medium">
                {card.description}
              </p>
            </Link>
          );
        })}
      </div>

      {/* Help Section */}
      <div className="bg-card rounded-2xl p-6 border-2 border-border">
        <div className="flex items-start gap-4">
          <HelpCircle className="h-6 w-6 text-[var(--portal-primary)] flex-shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <h4 className="text-base font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
              Need help with settings?
            </h4>
            <p className="text-sm text-muted-foreground font-medium">
              Visit our Help Center or contact support for assistance with your account configuration.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
