import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Security | How We Protect Your Family\'s Data | CommonGround',
  description: 'Your messages, schedule and records are encrypted in transit and at rest and never sold. You decide which professionals can see your case.',
  openGraph: {
    title: 'Security | How We Protect Your Family\'s Data | CommonGround',
    description: 'Your messages, schedule and records are encrypted in transit and at rest and never sold. You decide which professionals can see your case.',
    type: 'website',
  },
};

export default function SecurityLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
