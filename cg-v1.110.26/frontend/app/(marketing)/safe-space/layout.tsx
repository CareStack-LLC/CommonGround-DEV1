import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Need distance from the other parent? | CommonGround',
  description:
    'Handoffs without talking, messages kept inside the app, and a record you can take to court. Join early access free.',
  keywords:
    'domestic violence co-parenting app, no contact co-parenting, safe custody exchange app, dv survivor parenting app, supervised exchange app, GPS custody handoff, protective order co-parenting',
  alternates: { canonical: 'https://www.find-commonground.com/safe-space' },
  openGraph: {
    title: 'You Deserve to Feel Safe Raising Your Child — CommonGround',
    description:
      'Handoffs with one-tap GPS check-in, messages kept inside the app, and organized records you can export. Join early access free.',
    type: 'website',
    url: 'https://www.find-commonground.com/safe-space',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Need distance from the other parent? | CommonGround',
    description: 'No contact. No phone number. Full documentation.',
  },
};

export default function SafeSpaceLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
