import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'How CommonGround Works | Set Up Co-Parenting in Minutes',
  description: 'Add your court order or agreement once; the schedule, reminders and expense splits follow. Start on your own and invite the other parent later.',
  keywords: 'how co-parenting app works, getting started co-parenting, set up custody app, co-parenting onboarding, easy co-parenting setup',
  openGraph: {
    title: 'How CommonGround Works',
    description: 'From signup to family peace in 5 simple steps. Free to start, no credit card required.',
    type: 'website',
  },
};

export default function HowItWorksLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
