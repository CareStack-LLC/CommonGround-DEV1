'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { bottomBarRef } from '@/lib/kid-sos-clearance';
import { Home, Film, BookOpen, Gamepad2, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
}

const navItems: NavItem[] = [
  { href: '/my-circle/child/library', icon: BookOpen, label: 'Books' },
  { href: '/my-circle/child/my-circle-page', icon: Users, label: 'People' },
  { href: '/my-circle/child/dashboard', icon: Home, label: 'Home' },
  { href: '/my-circle/child/arcade', icon: Gamepad2, label: 'Games' },
  { href: '/my-circle/child/movies', icon: Film, label: 'Movies' },
];

function NavLink({ item, isActive }: { item: NavItem; isActive: boolean }) {
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      className={cn(
        'kid-target flex flex-col items-center justify-center gap-0.5 px-2 rounded-kid',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kid-go focus-visible:ring-offset-2',
        isActive ? 'bg-kid-go-wash text-kid-go' : 'text-kid-muted hover:text-kid-ink'
      )}
      aria-label={item.label}
      aria-current={isActive ? 'page' : undefined}
    >
      <Icon className="w-7 h-7" strokeWidth={isActive ? 2.4 : 1.8} />
      <span
        className={cn('text-base leading-tight', isActive ? 'font-bold' : 'font-medium')}
        style={{ fontFamily: 'var(--font-kid-body)' }}
      >
        {item.label}
      </span>
    </Link>
  );
}

export function KidBottomNav() {
  const pathname = usePathname();
  const isActiveCheck = (href: string) =>
    pathname === href || pathname?.startsWith(href + '/');

  return (
    <nav
      ref={bottomBarRef}
      aria-label="KidSpace"
      className="fixed bottom-0 left-0 right-0 z-50 bg-kid-card border-t border-kid-line"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex items-center justify-around h-20 px-2">
        {navItems.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            isActive={isActiveCheck(item.href)}
          />
        ))}
      </div>
    </nav>
  );
}
