import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'KidSpace for Grandparents & Family | Stay Connected to Your Grandchild | CommonGround',
  description:
    'Grandparents, aunts and uncles: once a parent adds you, video call and play games with the kids in KidSpace, inside the hours parents set. Join early access free.',
  keywords:
    'grandparent video call app, extended family co-parenting, grandparents rights app, family bonding app for kids, grandparent child video call, family connection app, grandchild bonding app',
  alternates: { canonical: 'https://www.find-commonground.com/my-circle' },
  openGraph: {
    title: 'Family Doesn\'t End at the Front Door — CommonGround KidSpace',
    description:
      'Video calls and games with the kids, inside the hours parents set. Join early access free.',
    type: 'website',
    url: 'https://www.find-commonground.com/my-circle',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'KidSpace for Extended Family | CommonGround',
    description: 'Stay connected to the kids who need you.',
  },
};

export default function MyCircleLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
