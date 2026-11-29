import type { Metadata } from 'next';
import { HowItWorksContent } from './_content';

export const metadata: Metadata = {
  title: 'Set it up once. Stop renegotiating. | CommonGround',
  description:
    'Add your court order once, invite the other parent when you’re ready, and let the schedule, reminders and expense splits follow. Free to join.',
  alternates: { canonical: '/how-it-works' },
  openGraph: {
    type: 'website',
    title: 'Set it up once. Stop renegotiating.',
    description:
      'Add your court order once. The schedule, reminders and expense splits follow from it.',
    url: 'https://www.find-commonground.com/how-it-works',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Set it up once. Stop renegotiating.',
    description: 'Add your court order once. The schedule, reminders and expense splits follow.',
  },
};

export default function HowItWorksPage() {
  return <HowItWorksContent />;
}
