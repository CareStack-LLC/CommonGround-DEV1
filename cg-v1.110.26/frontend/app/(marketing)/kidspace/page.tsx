import type { Metadata } from 'next';
import { KidSpaceContent } from './_content';

export const metadata: Metadata = {
  title: 'Stay close to your kids between homes | KidSpace',
  description:
    "On the other parent's days, your kids can still call you, play a game or share a story, with contacts and screen time you approve.",
  alternates: { canonical: '/kidspace' },
  openGraph: {
    type: 'website',
    title: "Miss them on the other parent's days? You can still be there.",
    description:
      'Safe video calls, play-together games, books and videos for kids in two homes, with contacts you approve.',
    url: 'https://www.find-commonground.com/kidspace',
    siteName: 'CommonGround',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Stay close to your kids between homes | KidSpace',
    description:
      'Calls, games and stories with both parents and the family you approve.',
  },
};

export default function KidSpacePage() {
  return <KidSpaceContent />;
}
