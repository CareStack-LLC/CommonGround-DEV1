import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Case records, not screenshots | CommonGround for Pros',
  description:
    'Stop rebuilding he-said-she-said from screenshots. See timestamped messages, handoffs and payments; export a SHA-256 checked PDF. Free for professionals.',
  keywords: [
    'family law software',
    'custody case management',
    'guardian ad litem tools',
    'co-parenting compliance data',
    'organized co-parenting records platform',
    'family law attorney tools',
    'custody evaluator software',
    'parenting coordinator tools',
    'mediator co-parenting tools',
    'co-parenting professional portal',
    'CommonGround professionals',
    'KidSpace',
  ],
  alternates: { canonical: '/professionals' },
  openGraph: {
    type: 'website',
    title: 'Case records, not screenshots | CommonGround for Pros',
    description:
      'Timestamped messages, handoffs and payments, exported with a SHA-256 integrity check. Free for attorneys, mediators and GALs.',
    url: 'https://www.find-commonground.com/professionals',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Case records, not screenshots | CommonGround',
    description:
      'Case records, not screenshots. Record exports, free for family law professionals.',
  },
};

export default function ProfessionalsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
