import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Accessibility Statement | CommonGround',
  description:
    'Our commitment to WCAG 2.1 AA, where CommonGround falls short today, and how to tell us about an accessibility problem.',
  alternates: { canonical: '/legal/accessibility' },
  openGraph: {
    type: 'website',
    title: 'Accessibility Statement | CommonGround',
    description:
      'Our commitment to WCAG 2.1 AA, the known gaps, and how to report an accessibility problem.',
    url: 'https://www.find-commonground.com/legal/accessibility',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary',
    title: 'Accessibility Statement | CommonGround',
    description: 'Our WCAG 2.1 AA commitment and how to report a problem.',
  },
};

const LAST_UPDATED = 'November 29, 2026';

/** Known gaps, stated plainly. Update this list as each one is fixed. */
const KNOWN_GAPS: { title: string; detail: string }[] = [
  {
    title: 'Some dialogs are hand-built',
    detail:
      'A few pop-up windows in the app were built by hand. They may not move keyboard focus into the dialog, keep focus inside it, or return focus when it closes. We are moving them to one tested dialog component.',
  },
  {
    title: 'Some clickable areas are not real buttons',
    detail:
      'In places, a card or row responds to a click but is not a button or link underneath. A keyboard or screen reader may not reach it or announce it. We are replacing these with proper buttons and links.',
  },
  {
    title: 'Some text is too small',
    detail:
      'A few labels, timestamps and captions are smaller than our 14px minimum. We are raising them, starting with the screens parents use most.',
  },
  {
    title: 'The calendar is hard to use with a keyboard',
    detail:
      'Moving between days and opening events in the schedule calendar does not yet work fully with a keyboard. We are adding keyboard controls to the calendar.',
  },
  {
    title: 'Charts have no table version yet',
    detail:
      'Charts, such as custody time and expense summaries, do not yet offer the same numbers as a table. A screen reader may not be able to read them. We are adding a table alternative to each chart.',
  },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <h2
        className="text-2xl sm:text-3xl text-foreground leading-tight"
        style={{ fontFamily: 'var(--font-serif)' }}
      >
        {title}
      </h2>
      <div className="mt-4 space-y-4 text-base leading-relaxed text-foreground">{children}</div>
    </section>
  );
}

export default function AccessibilityStatementPage() {
  return (
    <div className="min-h-screen bg-background">
      <article className="mx-auto max-w-3xl px-6 pt-24 pb-20 sm:pt-32">
        <header>
          <p className="text-sm font-semibold text-cg-sage">Legal</p>
          <h1
            className="mt-2 text-4xl sm:text-5xl text-foreground leading-[1.1]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Accessibility statement
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            CommonGround should work for every parent, child and professional who needs it,
            including people who use a screen reader, a keyboard, magnification or other assistive
            technology.
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            Last updated: <time dateTime="2026-11-29">{LAST_UPDATED}</time>
          </p>
        </header>

        <Section title="Our commitment">
          <p>
            We aim to meet the{' '}
            <a
              href="https://www.w3.org/TR/WCAG21/"
              className="font-medium text-cg-sage underline underline-offset-2 hover:text-cg-sage-dark"
            >
              Web Content Accessibility Guidelines (WCAG) 2.1
            </a>{' '}
            at level AA across our website and app. In practice that means:
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>Text and buttons use colours with enough contrast to read.</li>
            <li>Everything you can do with a mouse, you can do with a keyboard.</li>
            <li>Forms have visible labels, and errors say what went wrong and how to fix it.</li>
            <li>Status is never shown by colour alone; it always has a word or an icon too.</li>
            <li>Pages work when zoomed to 200% and on narrow phone screens.</li>
            <li>Animations respect your device&apos;s reduced-motion setting.</li>
          </ul>
          <p>
            Every change to our public pages is checked automatically for common accessibility
            problems before it goes live. Automated checks don&apos;t catch everything, so we also
            rely on reports from the people who use CommonGround.
          </p>
        </Section>

        <Section title="Where we fall short today">
          <p>
            CommonGround does not yet fully meet WCAG 2.1 AA. These are the gaps we know about and
            are working on:
          </p>
          <ul className="space-y-4">
            {KNOWN_GAPS.map((gap) => (
              <li key={gap.title} className="rounded-2xl border border-border bg-card p-5">
                <p className="font-semibold text-foreground">{gap.title}</p>
                <p className="mt-1 text-muted-foreground">{gap.detail}</p>
              </li>
            ))}
          </ul>
          <p>
            If one of these stops you from doing something you need to do, tell us. We will help
            you get it done another way while we fix it.
          </p>
        </Section>

        <Section title="Tell us about a problem">
          <p>
            If you find something on CommonGround that you can&apos;t use, or that is hard to use,
            please let us know through our{' '}
            <Link
              href="/help/contact"
              className="font-medium text-cg-sage underline underline-offset-2 hover:text-cg-sage-dark"
            >
              contact page
            </Link>
            . It helps to include:
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>the page or screen you were on;</li>
            <li>what you were trying to do and what happened;</li>
            <li>the device, browser and any assistive technology you use.</li>
          </ul>
          <p>
            We read every report. If you need information from CommonGround in a different
            format, ask us the same way and we will do our best to provide it.
          </p>
        </Section>
      </article>
    </div>
  );
}
