import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { LandingPageTemplate } from '@/components/marketing/landing-page-template';
import { LpAnalytics } from '@/components/marketing/lp-analytics';
import { JsonLd } from '@/components/marketing/json-ld';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/api\/v1\/?$/, '');

interface LandingPageData {
  slug: string;
  title: string;
  headline: string;
  subheadline?: string;
  hero_image_url?: string;
  body_html: string;
  cta_text: string;
  cta_url: string;
  seo_title?: string;
  seo_description?: string;
  og_image_url?: string;
  target_audience: string;
  utm_source?: string;
  utm_campaign?: string;
  sections_json?: {
    format_version: number;
    hero_label?: string;
    headline?: string;
    headline_accent?: string;
    subheadline?: string;
    cta_text?: string;
    pain_points_heading?: string;
    pain_points_subheading?: string;
    pain_points?: Array<{ old: string; cg: string }>;
    features_label?: string;
    features_heading?: string;
    features_subheading?: string;
    features?: Array<{ icon: string; name: string; tagline: string; description: string; accent: string }>;
    testimonial?: { quote: string; name: string; title: string; initial: string };
    early_adopter_label?: string;
    early_adopter_heading?: string;
    early_adopter_subheading?: string;
    faq_heading?: string;
    faqs?: Array<{ q: string; a: string }>;
  } | null;
}

async function fetchLandingPage(slug: string): Promise<LandingPageData | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/lp/${slug}`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

type Props = { params: Promise<{ slug: string }> };

/*
 * Pre-launch funnel. Parent landing pages all point at the early-access
 * list, whatever CTA text/URL the CMS row carries (older seeded rows say
 * "Start free" → /register, which is not open yet).
 */
const EARLY_ACCESS_CTA = 'Get early access';
const EARLY_ACCESS_HREF = '/early-access';
const EARLY_ACCESS_MICROCOPY = 'Free to join · No card · 30% off paid plans for 3 years';
const EARLY_ACCESS_OFFER =
  'Join free, with no card, and lock in 30% off any paid plan for 3 years.';

/* No real customer testimonials exist yet, so the quote slot is left out
 * (seeded rows used to carry a placeholder quote). */

function earlyAccessHref(url?: string): string {
  if (!url) return EARLY_ACCESS_HREF;
  return /\/(register|signup)(\b|\/|\?|$)/.test(url) ? EARLY_ACCESS_HREF : url;
}

function earlyAccessLabel(text?: string): string {
  if (!text || /start free|get started|sign up/i.test(text)) return EARLY_ACCESS_CTA;
  return text;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const data = await fetchLandingPage(slug);
  if (!data) return {};

  const title = data.seo_title || data.title || data.headline;
  const description = data.seo_description || data.subheadline || '';

  return {
    title,
    description,
    alternates: {
      canonical: `https://www.find-commonground.com/lp/${slug}`,
    },
    openGraph: {
      title,
      description,
      type: 'website',
      url: `https://www.find-commonground.com/lp/${slug}`,
      siteName: 'CommonGround',
      ...(data.og_image_url ? { images: [data.og_image_url] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(data.og_image_url ? { images: [data.og_image_url] } : {}),
    },
  };
}

export default async function DynamicLandingPage({ params }: Props) {
  const { slug } = await params;
  const data = await fetchLandingPage(slug);

  if (!data) {
    notFound();
  }

  const sections = data.sections_json;

  // V2 structured template rendering
  if (sections && sections.format_version === 2) {
    return (
      <>
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            name: data.title || data.headline,
            description: data.seo_description || data.subheadline,
            url: `https://www.find-commonground.com/lp/${slug}`,
            provider: {
              '@type': 'Organization',
              name: 'CommonGround',
              url: 'https://www.find-commonground.com',
            },
            offers: {
              '@type': 'Offer',
              name: 'Early access — 30% off for 3 years',
              description: 'Free to join, no card. 30% off any paid plan, locked in for 3 years.',
            },
          }}
        />
        <LpAnalytics slug={slug} />
        <LandingPageTemplate
          slug={slug}
          heroLabel={sections.hero_label || `For ${data.target_audience}`}
          headline={sections.headline || data.headline}
          headlineAccent={sections.headline_accent}
          subheadline={sections.subheadline || data.subheadline || ''}
          ctaText={earlyAccessLabel(sections.cta_text || data.cta_text)}
          heroImageUrl={data.hero_image_url}
          painPointsHeading={sections.pain_points_heading || 'Sound familiar?'}
          painPointsSubheading={sections.pain_points_subheading || ''}
          painPoints={sections.pain_points || []}
          featuresLabel={sections.features_label || 'Your corner'}
          featuresHeading={sections.features_heading || 'Tools built for you'}
          featuresSubheading={sections.features_subheading || ''}
          features={sections.features || []}
          earlyAdopterLabel={sections.early_adopter_label || 'Early access offer'}
          earlyAdopterHeading={sections.early_adopter_heading || 'Your kids need you present'}
          earlyAdopterSubheading={EARLY_ACCESS_OFFER}
          faqHeading={sections.faq_heading || 'Questions you might have'}
          faqs={sections.faqs || []}
        />
      </>
    );
  }

  // Legacy V1 fallback: raw HTML rendering
  // Legacy raw-HTML pages only: load the sanitizer (and its server-side DOM)
  // on demand, so structured V2 pages never pull jsdom into the request.
  const { sanitizeHtml } = await import('@/lib/sanitize');
  const safeBody = sanitizeHtml(data.body_html);

  return (
    <div className="min-h-screen bg-white">
      <LpAnalytics slug={slug} />

      <section className="relative bg-gradient-to-b from-cg-sand to-white pt-20 pb-16 px-4">
        <div className="max-w-4xl mx-auto text-center">
          <h1
            className="text-4xl md:text-5xl text-foreground mb-4 leading-tight"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            {data.headline}
          </h1>
          {data.subheadline && (
            <p className="text-lg md:text-xl text-gray-600 mb-8 max-w-2xl mx-auto">
              {data.subheadline}
            </p>
          )}
          <a
            href={earlyAccessHref(data.cta_url)}
            className="inline-flex items-center gap-2 px-8 py-4 bg-cg-sage hover:bg-cg-sage-dark text-white font-semibold rounded-xl text-lg transition-colors shadow-lg shadow-cg-sage/25"
          >
            {earlyAccessLabel(data.cta_text)}
          </a>
          <p className="mt-4 text-sm text-gray-500">{EARLY_ACCESS_MICROCOPY}</p>
        </div>
        {data.hero_image_url && (
          <div className="max-w-4xl mx-auto mt-12">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={data.hero_image_url} alt={data.headline} className="w-full rounded-2xl shadow-xl" />
          </div>
        )}
      </section>

      <section className="max-w-4xl mx-auto px-4 py-16">
        <div
          className="prose prose-lg max-w-none prose-headings:text-foreground prose-p:text-gray-600"
          dangerouslySetInnerHTML={{ __html: safeBody }}
        />
      </section>

      <section className="bg-cg-sage py-16 px-4">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-3xl font-bold text-white mb-4">Ready for calmer co-parenting?</h2>
          <p className="text-white/80 mb-8">{EARLY_ACCESS_OFFER}</p>
          <Link
            href={earlyAccessHref(data.cta_url)}
            className="inline-flex items-center gap-2 px-8 py-4 bg-white hover:bg-gray-50 text-cg-sage font-semibold rounded-xl text-lg transition-colors"
          >
            {earlyAccessLabel(data.cta_text)}
          </Link>
        </div>
      </section>
    </div>
  );
}
