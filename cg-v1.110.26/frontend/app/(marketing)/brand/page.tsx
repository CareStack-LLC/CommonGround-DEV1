import type { Metadata } from 'next';
import { BrandIcon } from '@/components/brand/brand-icon';

export const metadata: Metadata = {
  title: 'Brand Guide | CommonGround',
  description:
    "CommonGround's living brand guide: logo, colour, typography, voice, the custom icon set and imagery. Quietly modern. Emotionally safe. Court-credible.",
  alternates: { canonical: '/brand' },
  robots: { index: false, follow: false },
};

/* Text and button colours: the AA shades. Contrast ratios are against white. */
const TEXT_SAFE = [
  { hex: '#1C735B', varName: 'var(--cg-sage)', name: 'Kitchen-Table Sage', token: '--primary · --cg-sage', note: 'Primary buttons, links, "yours". White on it 5.8:1.', ink: '#FFFFFF' },
  { hex: '#16614C', varName: 'var(--cg-sage-dark)', name: 'Deep Sage', token: '--cg-sage-dark', note: 'Hover and pressed primary.', ink: '#FFFFFF' },
  { hex: '#2D6A8F', varName: 'var(--cg-slate)', name: 'Harbour Slate', token: '--secondary · --cg-slate', note: 'Information, secondary links.', ink: '#FFFFFF' },
  { hex: '#A04A0A', varName: 'var(--cg-amber)', name: 'Ember Amber', token: '--cg-amber', note: 'Warnings, "needs attention". Text-safe on white.', ink: '#FFFFFF' },
  { hex: '#1E3A4A', varName: 'var(--foreground)', name: 'Ink Navy', token: '--foreground', note: 'All body and heading text.', ink: '#FFFFFF' },
  { hex: '#4E6775', varName: 'var(--muted-foreground)', name: 'Weathered Blue-Grey', token: '--muted-foreground', note: 'Secondary text. 6:1 on white.', ink: '#FFFFFF' },
];

/* Decoration only: illustration, charts, the logo, dark surfaces. Never text on white. */
const DECORATIVE = [
  { hex: '#3DAA8A', varName: 'var(--cg-sage-bright)', name: 'Bright Sage', token: '--cg-sage-bright' },
  { hex: '#F5A623', varName: 'var(--cg-amber-bright)', name: 'Lantern Gold', token: '--cg-amber-bright' },
  { hex: '#4BA8C8', varName: 'var(--cg-slate-light)', name: 'Sky Blue', token: '--cg-slate-light' },
];

const SURFACES = [
  { hex: '#F4F8F7', varName: 'var(--background)', name: 'Morning Mist', token: '--background' },
  { hex: '#FFFFFF', varName: 'var(--card)', name: 'Card White', token: '--card' },
  { hex: '#D6ECE8', varName: 'var(--border)', name: 'Sea-Glass Border', token: '--border' },
  { hex: '#E8F4F0', varName: 'var(--cg-sage-subtle)', name: 'Sage Wash', token: '--cg-sage-subtle' },
  { hex: '#E0EFF8', varName: 'var(--cg-slate-subtle)', name: 'Slate Wash', token: '--cg-slate-subtle' },
  { hex: '#FEF7ED', varName: 'var(--cg-amber-subtle)', name: 'Amber Wash', token: '--cg-amber-subtle' },
];

const STATUS = [
  { hex: '#1C735B', varName: 'var(--cg-sage)', name: 'Success' },
  { hex: '#A04A0A', varName: 'var(--cg-amber)', name: 'Warning' },
  { hex: '#C53030', varName: 'var(--cg-error)', name: 'Error' },
  { hex: '#2D6A8F', varName: 'var(--cg-slate)', name: 'Info' },
];

const TYPE_SCALE: [string, string, string][] = [
  ['Display', '60', 'Marketing heroes'],
  ['Headline', '48', 'Page titles'],
  ['Section', '30', 'Section headings'],
  ['Title', '20', 'Card and dialog titles'],
  ['Body', '17', 'Marketing body (app 16)'],
  ['Label', '14', 'Buttons, labels, captions'],
];

const VOICE = [
  { trait: 'Calm', means: 'Even tone. No alarm unless something is truly urgent.', example: 'The handoff was marked missed.' },
  { trait: 'Plain', means: '8th-grade reading level, short sentences, common words.', example: "We couldn't save this. Try again." },
  { trait: 'Neutral', means: 'Never takes a side or keeps score between parents.', example: "The other parent hasn't replied yet." },
  { trait: 'Child-first', means: 'When it touches the kids, say so.', example: 'This helps keep pickups predictable for Maya.' },
];

const VOICE_RULES: [string, string][] = [
  ['Buttons', 'verb + object. "Approve expense", not "Submit".'],
  ['Errors', 'what happened, then what to do. No "Oops", no error codes.'],
  ['People', '"you" and "the other parent". Gender-neutral by default.'],
  ['KidSpace', '1–6 words a line, a picture with every label, never shame or scare.'],
  ['Honest limits', 'never call a check-in "verified" unless GPS confirmed it.'],
  ['Money', 'show who pays what before anyone pays. "Paid" only when Stripe confirmed it.'],
  ['Proof', 'never invent statistics, user counts or testimonials.'],
  ['Avoid', 'seamless, empower, unlock, battle, ex, visitation, fake urgency.'],
];

const ICON_GROUPS: { title: string; icons: { name: string; label: string }[] }[] = [
  {
    title: 'Brand',
    icons: [
      { name: 'logo-glyph', label: 'Mark' },
      { name: 'parents', label: 'Parents' },
      { name: 'child', label: 'Child' },
      { name: 'mycircle', label: 'My Circle' },
      { name: 'heart', label: 'Care' },
      { name: 'handshake', label: 'Collaboration' },
    ],
  },
  {
    title: 'Features',
    icons: [
      { name: 'aria', label: 'ARIA' },
      { name: 'timebridge', label: 'TimeBridge' },
      { name: 'clearfund', label: 'ClearFund' },
      { name: 'kidcoms', label: 'KidComs' },
      { name: 'kidspace', label: 'KidSpace' },
      { name: 'safespace', label: 'SafeSpace' },
      { name: 'freshstart', label: 'FreshStart' },
      { name: 'agreement', label: 'Agreement' },
      { name: 'exchange', label: 'Exchange' },
      { name: 'familyfile', label: 'Family Files' },
      { name: 'schedule', label: 'Schedule' },
      { name: 'custody', label: 'Custody' },
      { name: 'wallet', label: 'Child Wallet' },
    ],
  },
  {
    title: 'Portals',
    icons: [
      { name: 'professional', label: 'Professional' },
      { name: 'court', label: 'Court' },
      { name: 'compliance', label: 'Compliance' },
      { name: 'export', label: 'Court Export' },
    ],
  },
  {
    title: 'UI',
    icons: [
      { name: 'messages', label: 'Messages' },
      { name: 'video-call', label: 'Video Call' },
      { name: 'checkin', label: 'GPS Check-in' },
      { name: 'notifications', label: 'Notifications' },
      { name: 'settings', label: 'Settings' },
      { name: 'security', label: 'Security' },
      { name: 'privacy', label: 'Privacy' },
    ],
  },
];

const serif = { fontFamily: 'var(--font-serif)' } as const;

function Section({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mx-auto max-w-6xl px-6 py-14 border-t border-border">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cg-sage">
        {eyebrow}
      </p>
      <h2 className="mt-2 text-3xl md:text-4xl text-foreground" style={serif}>
        {title}
      </h2>
      <div className="mt-8">{children}</div>
    </section>
  );
}

export default function BrandPage() {
  return (
    <div className="bg-background text-foreground">
      {/* Hero */}
      <header className="mx-auto max-w-6xl px-6 pt-16 pb-10 text-center">
        <div className="mx-auto mb-8 flex h-28 w-28 items-center justify-center rounded-[26px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="CommonGround logo" width={92} height={92} />
        </div>
        <h1 className="text-4xl md:text-6xl leading-[1.05] tracking-[-0.02em]" style={serif}>
          CommonGround Brand Guide
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">
          Quietly modern. Emotionally safe. Court-credible. Every color, image,
          and icon exists to lower the temperature for families in conflict.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3 text-sm">
          <span className="rounded-full bg-cg-sage-subtle px-4 py-1.5 font-medium text-cg-sage-dark">
            Version 2.0
          </span>
          <span className="rounded-full bg-cg-slate-subtle px-4 py-1.5 font-medium text-cg-slate">
            Light-locked
          </span>
          <span className="rounded-full bg-cg-amber-subtle px-4 py-1.5 font-medium text-cg-amber-dark">
            30 brand icons
          </span>
        </div>
      </header>

      {/* Logo */}
      <Section eyebrow="Identity" title="The logo is a family">
        <div className="grid gap-8 md:grid-cols-3">
          <div className="rounded-2xl border border-border bg-white p-8">
            <div className="flex h-40 items-center justify-center rounded-xl bg-background">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon.svg" alt="Primary mark" width={120} height={120} />
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              Two parents — <span className="font-semibold text-cg-sage">teal</span> and{' '}
              <span className="font-semibold text-cg-slate">ocean blue</span> — held together by a{' '}
              <span className="font-semibold text-cg-amber">gold arch</span> above their{' '}
              <span className="font-semibold text-cg-amber">child</span>.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-white p-8">
            <div className="flex h-40 items-center justify-center gap-6 rounded-xl bg-foreground surface-dark">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/icons/logo-glyph.svg" alt="Glyph on navy" width={64} height={64} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon.svg" alt="Icon small" width={40} height={40} />
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              The <code className="rounded bg-background px-1">logo-glyph</code> works inline and on
              dark. Min 24px glyph / 32px full icon. Keep ¼-mark clear space.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-white p-8">
            <p className="text-sm font-semibold text-cg-error">Don't</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>· Recolor the two parents to one hue</li>
              <li>· Make the arch or child anything but gold</li>
              <li>· Add gradients, bevels, or glassmorphism</li>
              <li>· Rotate, skew, or stretch the mark</li>
            </ul>
          </div>
        </div>
      </Section>

      {/* Color */}
      <Section eyebrow="Color" title="Dark shades carry words, bright hues decorate">
        <p className="-mt-4 mb-8 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          WCAG 2.1 AA is the floor. Text, links and button fills use the dark AA shades
          below. The bright hues are for the logo, illustration, charts and dark surfaces
          only: never text on white, never behind white text.
        </p>

        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Text &amp; buttons (AA)
        </h3>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {TEXT_SAFE.map((c) => (
            <div key={c.token} className="overflow-hidden rounded-2xl border border-border bg-white">
              <div
                className="flex h-24 items-end p-3"
                style={{ backgroundColor: c.varName, color: c.ink }}
              >
                <span className="font-mono text-xs">{c.hex}</span>
              </div>
              <div className="p-3">
                <p className="text-sm font-semibold">{c.name}</p>
                <p className="font-mono text-xs text-muted-foreground">{c.token}</p>
                <p className="mt-1 text-xs text-muted-foreground">{c.note}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-10 grid gap-8 md:grid-cols-2">
          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Bright hues (decoration only)
            </h3>
            <div className="grid grid-cols-3 gap-3">
              {DECORATIVE.map((c) => (
                <div key={c.token} className="rounded-xl border border-border bg-white p-2">
                  <div className="h-12 rounded-lg" style={{ backgroundColor: c.varName }} />
                  <p className="mt-2 text-xs font-medium">{c.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{c.hex}</p>
                </div>
              ))}
            </div>
            <div className="surface-dark mt-4 rounded-xl bg-foreground p-4">
              <p className="text-sm font-semibold text-cg-sage-bright">Bright Sage on Ink Navy</p>
              <p className="text-sm text-cg-amber-bright">Lantern Gold on Ink Navy</p>
              <p className="mt-1 text-xs text-white">
                On dark sections add <code>.surface-dark</code> to swap the bright hues back in.
              </p>
            </div>
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Surfaces &amp; washes
            </h3>
            <div className="grid grid-cols-3 gap-3">
              {SURFACES.map((c) => (
                <div key={c.token} className="rounded-xl border border-border bg-white p-2">
                  <div
                    className="h-12 rounded-lg border border-border"
                    style={{ backgroundColor: c.varName }}
                  />
                  <p className="mt-2 text-xs font-medium">{c.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{c.hex}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-10">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Status: always a word or icon too
          </h3>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {STATUS.map((c) => (
              <div
                key={c.name}
                className="flex items-center justify-between rounded-xl px-4 py-3 text-white"
                style={{ backgroundColor: c.varName }}
              >
                <span className="text-sm font-semibold">{c.name}</span>
                <span className="font-mono text-xs">{c.hex}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Red is for system failures and safety only. Never colour the other parent&apos;s
            actions red or amber to imply fault.
          </p>
        </div>
      </Section>

      {/* Typography */}
      <Section eyebrow="Typography" title="Readable under stress">
        <div className="grid gap-8 md:grid-cols-2">
          <div className="space-y-6 rounded-2xl border border-border bg-white p-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Fraunces · headings
              </p>
              <p className="mt-2 text-5xl leading-tight" style={serif}>
                The calm way to co-parent
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Atkinson Hyperlegible Next · body and UI, 17px, 1.6 line-height
              </p>
              <p className="mt-2 text-[17px] leading-[1.6] text-foreground">
                Designed for low-vision readers. Our readers are often tired and on edge,
                reading on a phone at a handoff. Short sentences. Plain language.
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Andika · KidSpace, 18px minimum
              </p>
              <p
                className="mt-2 text-lg text-foreground"
                style={{ fontFamily: 'var(--font-kid-body)' }}
              >
                Your call is ready! Tap to say hi.
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                DM Mono · amounts, codes, times
              </p>
              <p className="mt-2 font-mono text-sm text-cg-slate">
                $1,240.00 · custody 57% / 43% · Fri 5:00 PM
              </p>
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-white p-8">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Hierarchy
            </p>
            <div className="mt-4 space-y-2">
              {TYPE_SCALE.map(([role, px, use]) => (
                <div key={role} className="flex items-baseline gap-4 border-b border-border pb-1">
                  <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">
                    {px}px
                  </span>
                  <span
                    className="truncate text-foreground"
                    style={{
                      fontSize: `${Math.min(Number(px), 40)}px`,
                      lineHeight: 1.2,
                      fontFamily: Number(px) >= 30 ? 'var(--font-serif)' : undefined,
                      fontWeight: role === 'Title' || role === 'Label' ? 600 : 400,
                    }}
                  >
                    {role} · {use}
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              Nothing anyone must read is smaller than 14px. Components use{' '}
              <code>var(--font-serif)</code>, <code>var(--font-sans)</code>,{' '}
              <code>var(--font-kid-body)</code> and <code>var(--font-mono)</code>, never a
              font name.
            </p>
          </div>
        </div>
      </Section>

      {/* Voice */}
      <Section eyebrow="Voice" title="Calm, plain, neutral">
        <p className="-mt-4 mb-8 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          We help by lowering the temperature and showing the next step, not by hyping.
          The full rules live in <code>docs/brand/COPY_PLAYBOOK.md</code>.
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {VOICE.map((v) => (
            <div key={v.trait} className="rounded-2xl border border-border bg-white p-6">
              <p className="font-semibold text-foreground">{v.trait}</p>
              <p className="mt-1 text-sm text-muted-foreground">{v.means}</p>
              <p className="mt-3 rounded-lg bg-background p-3 text-sm text-foreground">
                &ldquo;{v.example}&rdquo;
              </p>
            </div>
          ))}
        </div>
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <ul className="space-y-2 text-[15px] leading-relaxed text-foreground">
            {VOICE_RULES.slice(0, 4).map(([label, rule]) => (
              <li key={label}>
                <span className="font-semibold">{label}:</span> {rule}
              </li>
            ))}
          </ul>
          <ul className="space-y-2 text-[15px] leading-relaxed text-foreground">
            {VOICE_RULES.slice(4).map(([label, rule]) => (
              <li key={label}>
                <span className="font-semibold">{label}:</span> {rule}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* Icons */}
      <Section eyebrow="Iconography" title="A custom set drawn from the mark">
        <p className="-mt-4 mb-8 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          Duotone, brand-colored icons in the logo's rounded-line + gold-arch
          language. Use these for features, portals, and hero moments; keep Lucide
          for generic UI. Rendered via{' '}
          <code className="rounded bg-white px-1 py-0.5 text-cg-slate">&lt;BrandIcon /&gt;</code>.
        </p>
        <div className="space-y-8">
          {ICON_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {group.title}
              </h3>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7">
                {group.icons.map((icon) => (
                  <div
                    key={icon.name}
                    className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-white p-4 transition-shadow hover:shadow-[0_4px_12px_rgba(0,0,0,0.05)]"
                  >
                    <BrandIcon name={icon.name as never} size={34} />
                    <span className="text-center text-xs leading-tight text-muted-foreground">
                      {icon.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      {/* Imagery */}
      <Section eyebrow="Imagery" title="Real, diverse families — actually okay">
        <div className="grid gap-6 md:grid-cols-2">
          <ul className="space-y-3 text-[15px] leading-relaxed text-muted-foreground">
            <li>
              <span className="font-semibold text-foreground">Real &amp; multicultural.</span> Diverse
              ages, ethnicities, and family shapes — deliberate, never tokenized.
            </li>
            <li>
              <span className="font-semibold text-foreground">Warm natural light.</span> Soft daylight,
              golden hour, teal-green shadows and warm highlights.
            </li>
            <li>
              <span className="font-semibold text-foreground">Candid, not stock-posed.</span> Genuine
              moments — a laugh, a piggyback, a relieved exhale.
            </li>
            <li>
              <span className="font-semibold text-foreground">Show the calm after.</span> No conflict,
              no courtrooms, no tears. Hopeful and bright.
            </li>
            <li>
              <span className="font-semibold text-foreground">Light-locked &amp; clean.</span> No dark or
              glass treatments, no baked-in text, no logos.
            </li>
          </ul>
          <div className="rounded-2xl border border-border bg-white p-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Higgsfield style suffix
            </p>
            <p className="mt-3 rounded-xl bg-background p-4 text-[13px] italic leading-relaxed text-muted-foreground">
              Natural candid lifestyle photography, warm soft natural daylight,
              gentle film-like color grading with calm teal-green and warm golden
              tones, shallow depth of field, authentic and emotionally warm,
              hopeful reassuring mood, real diverse multicultural people, clean and
              airy, no text, no watermark, no logos, photorealistic.
            </p>
          </div>
        </div>
      </Section>

      <footer className="mx-auto max-w-6xl px-6 py-12 border-t border-border text-sm text-muted-foreground">
        Living document · maintained alongside{' '}
        <code className="text-cg-slate">globals.css</code>,{' '}
        <code className="text-cg-slate">design-tokens.ts</code>, and{' '}
        <code className="text-cg-slate">public/brand/icons</code>. See{' '}
        <code className="text-cg-slate">docs/brand/BRAND_GUIDE.md</code> for the full reference.
      </footer>
    </div>
  );
}
