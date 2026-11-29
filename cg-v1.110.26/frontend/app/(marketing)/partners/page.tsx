import type { Metadata } from 'next';
import { PartnersDirectoryContent } from './_content';

export const metadata: Metadata = {
  title: 'Community partners | CommonGround',
  description:
    'Nonprofits giving the families they serve free access to CommonGround. Run a program for separated parents? Apply for a grant partnership.',
  alternates: { canonical: '/partners' },
  openGraph: {
    type: 'website',
    title: 'Community partners | CommonGround',
    description:
      'Nonprofits giving the families they serve free access to CommonGround.',
    url: 'https://www.find-commonground.com/partners',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary',
    title: 'Community partners | CommonGround',
    description:
      'Nonprofits giving the families they serve free access to CommonGround.',
  },
};

export default function PartnersDirectoryPage() {
  return <PartnersDirectoryContent />;
}
