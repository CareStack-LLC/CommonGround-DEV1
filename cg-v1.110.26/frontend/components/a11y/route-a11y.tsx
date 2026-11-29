'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Route-level accessibility for client-rendered pages.
 *
 * 1. Page titles (WCAG 2.4.2). Most app pages are client components and can't
 *    export `metadata`, so ~218 routes shared the site title. This sets a
 *    specific title on every navigation — unless the page already set its own
 *    (server `metadata` or its own `document.title`). The title is also what
 *    Next's route announcer reads to screen readers on navigation.
 * 2. Skip link target (WCAG 2.4.1). The skip link pointed at a wrapper that
 *    contained the navigation, so "skip" landed before the nav. On each route
 *    this moves `#main-content` to the page's <main> (or its first heading's
 *    section) so the skip link jumps past the navigation.
 */

const SITE = 'CommonGround';
const DEFAULT_TITLE = 'CommonGround | The Calm Way to Co-Parent';

// First match wins. Order specific routes before general ones.
const TITLES: Array<[RegExp, string]> = [
  [/^\/dashboard\/?$/, 'Dashboard'],
  [/^\/messages\/call/, 'Call'],
  [/^\/messages/, 'Messages'],
  [/^\/schedule/, 'Schedule'],
  [/^\/payments\/new/, 'New payment request'],
  [/^\/payments\/[^/]+\/verify/, 'Verify payment'],
  [/^\/payments\/[^/]+/, 'Payment details'],
  [/^\/payments/, 'Payments'],
  [/^\/wallet\/child/, 'Child wallet'],
  [/^\/wallet/, 'Wallet'],
  [/^\/agreements\/[^/]+\/builder/, 'Agreement builder'],
  [/^\/agreements\/[^/]+\/aria/, 'Agreement with ARIA'],
  [/^\/agreements\/[^/]+/, 'Agreement'],
  [/^\/agreements/, 'Agreements'],
  [/^\/family-files\/[^/]+\/children\/[^/]+/, 'Child profile'],
  [/^\/family-files\/[^/]+\/kidcoms\/session/, 'Video call'],
  [/^\/family-files\/[^/]+\/kidcoms/, 'KidComs'],
  [/^\/family-files\/[^/]+\/my-circle/, 'My Circle'],
  [/^\/family-files\/[^/]+\/read/, 'Read together'],
  [/^\/family-files\/[^/]+\/wallet/, 'Family wallet'],
  [/^\/family-files\/[^/]+/, 'Family file'],
  [/^\/family-files/, 'Family files'],
  [/^\/kidcoms\/settings/, 'KidComs settings'],
  [/^\/kidcoms\/[^/]+/, 'Video call'],
  [/^\/kidcoms/, 'KidComs'],
  [/^\/settings\/account/, 'Account settings'],
  [/^\/settings\/billing/, 'Billing'],
  [/^\/settings\/notifications/, 'Notification settings'],
  [/^\/settings\/security/, 'Security settings'],
  [/^\/settings\/reports/, 'Reports'],
  [/^\/settings/, 'Settings'],
  [/^\/my-circle\/child\/dashboard/, 'KidSpace home'],
  [/^\/my-circle\/child\/movies/, 'Movies'],
  [/^\/my-circle\/child\/library/, 'Library'],
  [/^\/my-circle\/child\/arcade/, 'Games'],
  [/^\/my-circle\/child\/chat/, 'Chat'],
  [/^\/my-circle\/child\/call/, 'Video call'],
  [/^\/my-circle\/child\/chores/, 'Chores'],
  [/^\/my-circle\/child\/rewards/, 'Rewards'],
  [/^\/my-circle\/child\/wallet/, 'My wallet'],
  [/^\/my-circle\/child\/?$/, 'KidSpace sign-in'],
  [/^\/my-circle\/contact/, 'My Circle'],
  [/^\/professional\/cases\/[^/]+/, 'Case'],
  [/^\/professional\/cases/, 'Cases'],
  [/^\/professional\/intake/, 'Intake'],
  [/^\/professional\/messages/, 'Messages'],
  [/^\/professional\/dashboard/, 'Practice dashboard'],
  [/^\/professional/, 'Professional portal'],
  [/^\/court-portal\/cases\/[^/]+/, 'Court case'],
  [/^\/court-portal/, 'Court portal'],
  [/^\/superadmin/, 'Admin'],
  [/^\/login/, 'Sign in'],
  [/^\/register/, 'Create your account'],
  [/^\/forgot-password/, 'Reset your password'],
  [/^\/reset-password/, 'Choose a new password'],
];

function titleFromPath(path: string): string {
  const hit = TITLES.find(([re]) => re.test(path));
  if (hit) return hit[1];
  const seg = path.split('/').filter((s) => s && !/^[0-9a-f-]{8,}$/i.test(s)).pop();
  return seg ? seg.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : 'Home';
}

function moveSkipTarget() {
  const old = document.getElementById('main-content');
  const target =
    document.querySelector<HTMLElement>('main') ||
    document.querySelector<HTMLElement>('[role="main"]') ||
    (document.querySelector('h1')?.closest('section, article, div') as HTMLElement | null);
  if (!target || target === old) return;
  if (old) old.removeAttribute('id');
  target.id = 'main-content';
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
}

export function RouteA11y() {
  const pathname = usePathname() || '/';

  useEffect(() => {
    // Let the page render (and set its own title) first.
    const t = window.setTimeout(() => {
      if (pathname !== '/' && (document.title === DEFAULT_TITLE || !document.title)) {
        document.title = `${titleFromPath(pathname)} · ${SITE}`;
      }
      moveSkipTarget();
    }, 50);
    return () => window.clearTimeout(t);
  }, [pathname]);

  return null;
}
