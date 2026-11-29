import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

/**
 * Individual case studies are not published.
 *
 * The earlier entries in content/case-studies were placeholders with
 * invented firms, quotes, ratings and outcome numbers. Until a real,
 * verified case study exists, every /case-studies/[slug] URL sends the
 * visitor to the pilot program page instead.
 */

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

export default async function CaseStudyPage({ params }: Props) {
  await params;
  redirect('/case-studies');
}
