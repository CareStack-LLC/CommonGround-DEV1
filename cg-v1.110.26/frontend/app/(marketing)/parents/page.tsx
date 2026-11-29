import type { Metadata } from 'next';
import { ParentsContent } from './_content';

export const metadata: Metadata = {
  title: 'Co-parenting app when every text is a fight | CommonGround',
  description:
    'Every text turns into an argument? Keep messages calm, handoffs predictable and costs fair, with a court-ready record. Join early access, free.',
  alternates: { canonical: '/parents' },
  openGraph: {
    type: 'website',
    title: 'Co-parenting app when every text is a fight | CommonGround',
    description:
      'Calmer messages, one-tap GPS check-in at handoffs, fair expense splits and a court-ready record. Join early access, free.',
    url: 'https://www.find-commonground.com/parents',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Co-parenting app when every text is a fight | CommonGround',
    description:
      'Calmer messages, quiet handoffs, fair splits and a court-ready record.',
  },
};

export default function ParentsPage() {
  return <ParentsContent />;
}
