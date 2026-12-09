import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Features | CommonGround AI co-parenting platform',
  description:
    'ARIA AI messaging, automatic scheduling, ClearFund expenses, KidSpace video calls, Silent Handoff GPS exchanges, and organized records.',
  keywords:
    'co-parenting features, AI co-parenting messaging, custody schedule app, child video calls co-parenting, GPS custody exchange, organized co-parenting records app, ARIA messaging, KidSpace, Silent Handoff, the shared schedule, ClearFund',
  alternates: { canonical: '/features' },
  openGraph: {
    type: 'website',
    title: 'Features | CommonGround AI co-parenting platform',
    description:
      'AI messaging, automated schedules, child video calls, GPS check-in at handoffs, and organized records.',
    url: 'https://www.find-commonground.com/features',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Features | CommonGround AI co-parenting platform',
    description:
      'AI messaging, automated schedules, child video calls, GPS handoffs, and organized records.',
  },
};

export default function FeaturesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
