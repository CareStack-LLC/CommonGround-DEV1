import type { Metadata } from 'next';
import { ARIAContent } from './_content';

export const metadata: Metadata = {
  title: 'Tired of every text turning into a fight? | CommonGround',
  description:
    'ARIA reviews co-parenting messages before they send, suggests calmer wording and blocks threats. You choose what sends. Try the demo, free.',
  alternates: { canonical: '/aria' },
  openGraph: {
    type: 'website',
    title: 'Tired of every text turning into a fight?',
    description:
      'ARIA reviews messages before they send, suggests calmer wording and blocks threats. You choose what sends.',
    url: 'https://www.find-commonground.com/aria',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tired of every text turning into a fight?',
    description:
      'ARIA suggests calmer wording before a message sends. You choose what sends.',
  },
};

export default function ARIAPage() {
  return <ARIAContent />;
}
