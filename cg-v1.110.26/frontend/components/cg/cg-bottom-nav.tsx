'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home,
  MessageCircle,
  Calendar,
  Wallet,
  FileText,
  Users,
  Video,
  Settings,
  type LucideIcon,
} from 'lucide-react';

/* =============================================================================
   CGBottomNav - Mobile Bottom Navigation
   Consistent bottom navigation across the app
   ============================================================================= */

interface NavItem {
  href: string;
  icon: LucideIcon;
  label: string;
  badge?: number;
}

interface CGBottomNavProps {
  items?: NavItem[];
  familyFileId?: string;
  className?: string;
}

export function CGBottomNav({ items, familyFileId, className }: CGBottomNavProps) {
  const pathname = usePathname();

  // Default navigation items for family file context
  const defaultItems: NavItem[] = familyFileId
    ? [
        { href: `/family-files/${familyFileId}`, icon: Home, label: 'Home' },
        { href: `/messages`, icon: MessageCircle, label: 'Chat' },
        { href: `/schedule`, icon: Calendar, label: 'Schedule' },
        { href: `/payments`, icon: Wallet, label: 'Finances' },
        { href: `/family-files/${familyFileId}/kidcoms`, icon: Video, label: 'KidSpace' },
      ]
    : [
        { href: '/family-files', icon: Home, label: 'Home' },
        { href: '/messages', icon: MessageCircle, label: 'Chat' },
        { href: '/schedule', icon: Calendar, label: 'Schedule' },
        { href: '/payments', icon: Wallet, label: 'Finances' },
        { href: '/settings', icon: Settings, label: 'Settings' },
      ];

  const navItems = items || defaultItems;

  return (
    <nav
      aria-label="Main"
      className={cn(
        'fixed bottom-0 left-0 right-0 z-50',
        'bg-card border-t border-border',
        'safe-area-bottom',
        className
      )}
    >
      <div className="flex items-center justify-around px-2 py-2">
        {navItems.map((item) => {
          const isActive =
            pathname === item.href ||
            (item.href !== '/' && pathname.startsWith(item.href));
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex flex-col items-center gap-1 px-3 py-2 rounded-xl transition-colors duration-200',
                'min-w-[64px] min-h-[44px]',
                isActive
                  ? 'text-cg-sage bg-cg-sage-subtle'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              )}
            >
              <div className="relative">
                <Icon className="h-5 w-5" aria-hidden="true" />
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-5 h-5 px-1 bg-cg-error text-white text-xs font-bold rounded-full flex items-center justify-center">
                    {item.badge > 9 ? '9+' : item.badge}
                    <span className="sr-only"> new</span>
                  </span>
                )}
              </div>
              <span className="text-xs font-medium">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/* =============================================================================
   CGChildBottomNav - Kid-friendly bottom navigation
   Larger touch targets, fun colors, emojis
   ============================================================================= */

interface ChildNavItem {
  href: string;
  emoji: string;
  label: string;
  color: 'purple' | 'blue' | 'green' | 'pink' | 'amber';
}

interface CGChildBottomNavProps {
  items?: ChildNavItem[];
  className?: string;
}

export function CGChildBottomNav({ items, className }: CGChildBottomNavProps) {
  const pathname = usePathname();

  const defaultItems: ChildNavItem[] = [
    { href: '/my-circle/child/dashboard', emoji: '🏠', label: 'Home', color: 'purple' },
    { href: '/my-circle/child/messages', emoji: '💬', label: 'Chat', color: 'blue' },
    { href: '/my-circle/child/gallery', emoji: '🖼️', label: 'Gallery', color: 'green' },
  ];

  const navItems = items || defaultItems;

  const colorClasses = {
    purple: 'bg-cg-slate-subtle text-cg-slate',
    blue: 'bg-cg-slate-subtle text-cg-slate',
    green: 'bg-cg-sage-subtle text-cg-sage-dark',
    pink: 'bg-cg-amber-subtle text-cg-amber-dark',
    amber: 'bg-cg-amber-subtle text-cg-amber-dark',
  };

  return (
    <nav
      aria-label="Main"
      className={cn(
        'fixed bottom-0 left-0 right-0 z-50',
        'bg-card border-t-4 border-cg-slate-subtle',
        'safe-area-bottom',
        className
      )}
    >
      <div className="flex items-center justify-around px-4 py-3">
        {navItems.map((item) => {
          const isActive = pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex flex-col items-center gap-1 px-4 py-2 min-h-[64px] min-w-[64px] rounded-2xl transition-colors duration-200',
                isActive
                  ? colorClasses[item.color]
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {/* KidSpace pairs each label with a picture; the emoji is decorative. */}
              <span className="text-2xl" aria-hidden="true">{item.emoji}</span>
              <span className="text-xs font-bold">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
