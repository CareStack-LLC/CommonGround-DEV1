import type { Metadata } from 'next';
import { SecurityContent } from './_content';

export const metadata: Metadata = {
  title: 'Is my co-parenting data private? | CommonGround',
  description:
    "Encrypted in transit and at rest, never sold, and seen only by professionals you approve. Messages can't be deleted; exports carry a SHA-256 check.",
  alternates: { canonical: '/security' },
  openGraph: {
    type: 'website',
    title: 'Is my co-parenting data private? | CommonGround',
    description:
      'Encrypted, never sold, and seen only by professionals you approve.',
    url: 'https://www.find-commonground.com/security',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary',
    title: 'Is my co-parenting data private? | CommonGround',
    description:
      'Encrypted, never sold, and seen only by professionals you approve.',
  },
};

export default function SecurityPage() {
  return <SecurityContent />;
}
