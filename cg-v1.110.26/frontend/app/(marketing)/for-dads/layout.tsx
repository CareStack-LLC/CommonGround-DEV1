import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Co-Parenting App for Dads | Stay in Your Kids\' Lives | CommonGround',
  description:
    'Walking on eggshells with every text? Keep messages calm, your parenting time on the record, and stay close to your kids between visits.',
  keywords:
    'co-parenting app for dads, fathers rights co-parenting, see my kids co-parenting app, co-parent weaponizing kids, parental alienation app, dad co-parenting tool, father custody app',
  alternates: { canonical: 'https://www.find-commonground.com/for-dads' },
  openGraph: {
    title: 'Being a Good Dad Shouldn\'t Feel Like Walking on Eggshells — CommonGround',
    description:
      'Calmer messages, parenting time on the record, and video calls with your kids between visits. Join early access free.',
    type: 'website',
    url: 'https://www.find-commonground.com/for-dads',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Co-Parenting App for Dads | CommonGround',
    description: 'Stop walking on eggshells. Start being the dad you are.',
  },
};

export default function ForDadsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
