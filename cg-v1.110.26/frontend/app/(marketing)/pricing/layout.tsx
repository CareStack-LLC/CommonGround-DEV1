import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pricing — CommonGround plans from $17.99/mo',
  description:
    'Calmer co-parenting messages and GPS check-in at handoffs on a free plan. Plus ($17.99/mo) runs the schedule and adds KidSpace for your kids; Complete ($34.99/mo) adds Circle for grandparents, supervised visits and detailed case reports.',
  keywords:
    'co-parenting app pricing, free co-parenting app, custody app cost, co-parenting subscription, CommonGround plans, affordable co-parenting, KidSpace video calls pricing',
  alternates: { canonical: '/pricing' },
  openGraph: {
    type: 'website',
    title: 'Pricing — CommonGround plans from $17.99/mo',
    description:
      'Calmer messages, free. Plus ($17.99/mo) runs the schedule and adds KidSpace for your kids; Complete ($34.99/mo) adds Circle for grandparents, supervised visits and detailed case reports.',
    url: 'https://www.find-commonground.com/pricing',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Pricing — CommonGround plans from $17.99/mo',
    description:
      'Calmer messages, free. Paid plans from $17.99/mo when you want the schedule handled for you.',
  },
};

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
