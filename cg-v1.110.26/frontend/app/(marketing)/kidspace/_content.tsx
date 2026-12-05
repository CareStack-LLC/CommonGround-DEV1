'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
    Shield,
    Gamepad2,
    Film,
    BookOpen,
    CalendarDays,
    CheckCircle,
    ArrowRight,
    Lock,
    Eye,
    Users,
    Flag,
    PhoneCall,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { BrandIcon, type BrandIconName } from '@/components/brand/brand-icon';
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
} from '@/components/ui/accordion';
import { EARLY_ACCESS } from '@/lib/early-access';

/**
 * KidSpace Landing Page
 *
 * Reader: a parent who misses their kids on the other parent's days, or
 * worries the kids feel stuck in the middle. Lead with that, then show how
 * KidSpace (calls, play-together games, curated books and videos, parent
 * controls) gives the kids a calm way to stay close to both homes.
 */

const RISK_REVERSAL = EARLY_ACCESS.termsLine;

/* What the reader is living with */
const PROBLEMS = [
    'Goodnight calls depend on whose phone is free and whether anyone picks up.',
    'Your kids feel caught in the middle when they just want to talk to you.',
    'Free video apps weren’t made for kids, and you can’t see who else is on them.',
];

/* Zig-zag "things you can do together" rows */
const DO_TOGETHER: {
    eyebrow: string;
    icon?: LucideIcon;
    brandIcon?: BrandIconName;
    title: string;
    body: string;
    image: string;
    alt: string;
    accent: 'sage' | 'amber';
}[] = [
    {
        eyebrow: 'Call',
        brandIcon: 'kidspace',
        title: 'Goodnight is one tap away',
        body: 'Your kids video call you and the other parent, and on Complete, the family you approve. No borrowed phone, no asking permission each time.',
        image: '/images/marketing/cg_kidspace_call.jpg',
        alt: 'A child happily video-calling a parent from KidSpace',
        accent: 'sage',
    },
    {
        eyebrow: 'Play',
        icon: Gamepad2,
        title: 'Something to do besides “how was school?”',
        body: 'Play together during the call: Four in a Row, Checkers, Memory Match, Dots and Boxes or Tic Tac Toe. Easier than small talk.',
        image: '/images/marketing/cg_kidspace_play.jpg',
        alt: 'Two siblings laughing while playing a game together in KidSpace',
        accent: 'amber',
    },
    {
        eyebrow: 'Watch and read',
        icon: Film,
        title: 'Share a video or a story from two homes',
        body: 'Pick from a small, age-filtered library of books and videos. On Complete, Watch Together lets you enjoy them at the same moment on a call. No open YouTube.',
        image: '/images/marketing/cg_kidspace_movie.jpg',
        alt: 'A child cozy under a blanket watching a show in KidSpace',
        accent: 'sage',
    },
];

/* Built for kids, set by you */
const MORE_FEATURES = [
    { icon: Lock, title: 'Sign-in a 4-year-old can manage', body: 'Kids tap their picture and enter a PIN on a tablet you set up.', color: 'bg-cg-sage-subtle text-cg-sage-dark' },
    { icon: BookOpen, title: 'Books and videos for their age', body: 'A curated library filtered by age. You can hide any title.', color: 'bg-cg-amber-subtle text-cg-amber' },
    { icon: CalendarDays, title: 'Screen time you decide', body: 'Set daily limits. When time is up, KidSpace tells them kindly.', color: 'bg-cg-slate-subtle text-cg-slate' },
    { icon: Shield, title: 'An SOS button', body: 'If your child needs help, there is one big button to tap.', color: 'bg-cg-amber-subtle text-cg-amber' },
];

/* Safety and parent controls */
const SAFETY = [
    { icon: Users, title: 'You approve every contact', body: 'Only you, the other parent and, on Complete, up to 5 approved contacts can call. New contacts need both parents’ approval unless your family changes that setting. Remove anyone at any time.' },
    { icon: PhoneCall, title: 'Calls have limits', body: 'Set calling hours and how long calls can last.' },
    { icon: Eye, title: 'You can see each call', body: 'The activity log shows who called and when.' },
    { icon: Flag, title: 'Supervised visits when required', body: 'On Complete, if a court or both parents require it, ARIA can supervise calls and write a report.' },
];

const FAQS = [
    {
        value: 'other-parent',
        q: 'What if the other parent won’t join?',
        a: 'You can set up KidSpace and give consent on your own. Your kids can play, read, watch and call you, and on Complete, the family you approve. If the other parent joins later, they can call too.',
    },
    {
        value: 'middle',
        q: 'Will this put my kids in the middle?',
        a: 'KidSpace is the kids’ space, not a place for parent business. Parent-to-parent messages, schedules and money stay in the parent app. Here it is just calls, games, books and videos.',
    },
    {
        value: 'who',
        q: 'Who can my child talk to?',
        a: 'Only you and the other parent. On Complete, you can also approve up to 5 contacts, such as grandparents. New contacts need both parents’ approval unless your family changes that setting. You can remove anyone at any time.',
    },
    {
        value: 'supervised',
        q: 'How do supervised calls work?',
        a: 'Supervised visits are part of Complete. When a court or both parents require it, ARIA watches the call. It sends the parent a private warning, then pauses, then ends the call if needed, and writes a report. It doesn’t replace court-ordered supervision.',
    },
    {
        value: 'age',
        q: 'What age range is KidSpace for?',
        a: 'Children ages 3–12. Younger kids tap pictures to get around, and books and videos are filtered by age.',
    },
    {
        value: 'private',
        q: 'Is it private?',
        a: 'Your family’s data is encrypted in transit, and children’s health and care details are also encrypted in our database. We never sell your data.',
    },
    {
        value: 'cost',
        q: 'What does it cost?',
        a: 'KidSpace comes with Plus ($17.99/mo): calls, play-together games and the book library with your kids. Complete ($34.99/mo) adds Watch Together and up to 5 grandparents or other trusted adults. Paying yearly saves up to 17% on paid plans.',
    },
];

function PrimaryCta({ size = 'lg' }: { size?: 'lg' | 'xl' }) {
    return (
        <Link
            href="/early-access"
            className={
                size === 'xl'
                    ? 'inline-flex items-center justify-center px-10 py-5 bg-cg-sage text-white font-bold text-lg rounded-full hover:bg-[#2D8A6A] transition-all shadow-xl hover:-translate-y-1 group'
                    : 'inline-flex items-center justify-center px-8 py-4 bg-cg-sage text-white font-semibold rounded-full hover:bg-[#2D8A6A] transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5 group text-lg'
            }
        >
            Get early access
            <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
        </Link>
    );
}

export function KidSpaceContent() {
    return (
        <div className="min-h-screen bg-cg-sand">

            {/* HERO */}
            <section className="pt-12 pb-14 lg:pt-16 lg:pb-20">
                <div className="max-w-6xl mx-auto px-6 grid items-center gap-10 lg:gap-14 lg:grid-cols-2">
                    <div className="text-center lg:text-left">
                        <div className="flex flex-wrap justify-center lg:justify-start gap-2.5 mb-6">
                            <span className="inline-flex items-center gap-1.5 bg-cg-amber-subtle text-cg-amber px-3 py-1 text-sm font-medium rounded-full">
                                Ages 3–12
                            </span>
                            <span className="inline-flex items-center gap-1.5 bg-cg-sage-subtle text-cg-sage-dark px-3 py-1 text-sm font-medium rounded-full">
                                <Users className="w-3.5 h-3.5" /> Contacts you approve
                            </span>
                            <span className="inline-flex items-center gap-1.5 bg-cg-slate-subtle text-cg-slate px-3 py-1 text-sm font-medium rounded-full">
                                <Eye className="w-3.5 h-3.5" /> Parent controls
                            </span>
                        </div>

                        <h1
                            className="text-4xl md:text-5xl lg:text-6xl text-foreground mb-6 leading-[1.08]"
                            style={{ fontFamily: 'var(--font-serif)' }}
                        >
                            Miss them on the other parent&apos;s days?{' '}
                            <span className="text-cg-sage">You can still be there.</span>
                        </h1>

                        <p className="text-lg md:text-xl text-gray-600 mb-8 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                            A goodnight call, a game of checkers, a story before bed. KidSpace gives your kids a safe place to stay close to both homes, with contacts and screen time you approve.
                        </p>

                        <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4">
                            <PrimaryCta />
                            <Link
                                href="/pricing"
                                className="inline-flex items-center justify-center px-6 py-3 text-foreground font-semibold underline-offset-4 hover:underline hover:text-cg-sage transition-colors"
                            >
                                See plans &amp; pricing
                            </Link>
                        </div>

                        <p className="mt-4 text-sm text-gray-500">{RISK_REVERSAL}</p>
                        <p className="mt-1 text-sm text-gray-500">
                            KidSpace comes with Plus ($17.99/mo).
                        </p>
                    </div>

                    <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
                        <Image
                            src="/images/marketing/cg_kidspace_hero.jpg"
                            alt="A delighted child playing in KidSpace on a tablet"
                            width={1200}
                            height={800}
                            priority
                            className="w-full h-auto rounded-3xl shadow-xl object-cover"
                        />
                    </div>
                </div>
            </section>

            {/* PROBLEM */}
            <section className="py-14 md:py-16 bg-white">
                <div className="max-w-3xl mx-auto px-6">
                    <h2
                        className="text-3xl md:text-4xl text-foreground mb-8 text-center"
                        style={{ fontFamily: 'var(--font-serif)' }}
                    >
                        Two homes can feel like a long way apart
                    </h2>
                    <ul className="space-y-4">
                        {PROBLEMS.map((p) => (
                            <li key={p} className="bg-cg-sand rounded-2xl p-5 text-lg text-gray-700">
                                {p}
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            {/* THINGS YOU CAN DO TOGETHER — zig-zag */}
            <section className="pt-4 pb-14 md:pb-20 bg-white">
                <div className="max-w-5xl mx-auto px-6 text-center mb-12 md:mb-16">
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-cg-sage mb-3">
                        What changes
                    </p>
                    <h2
                        className="text-3xl md:text-4xl text-foreground mb-4"
                        style={{ fontFamily: 'var(--font-serif)' }}
                    >
                        Real time together, <span className="text-cg-sage">from either home</span>
                    </h2>
                    <p className="text-lg text-gray-600 max-w-2xl mx-auto">
                        Your kids get their own space to see you, play and share a story. Nobody has to hand over a phone.
                    </p>
                </div>

                <div className="max-w-6xl mx-auto px-6 space-y-16 lg:space-y-24">
                    {DO_TOGETHER.map((row, i) => {
                        const imageLeft = i % 2 === 1;
                        const Icon = row.icon;
                        const gold = row.accent === 'amber';
                        return (
                            <div key={row.title} className="grid items-center gap-10 lg:gap-16 lg:grid-cols-2">
                                <div className={imageLeft ? 'lg:order-1' : 'lg:order-2'}>
                                    <Image
                                        src={row.image}
                                        alt={row.alt}
                                        width={1000}
                                        height={667}
                                        className="w-full h-auto rounded-3xl shadow-xl object-cover"
                                    />
                                </div>
                                <div className={imageLeft ? 'lg:order-2' : 'lg:order-1'}>
                                    <div className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl mb-5 ${gold ? 'bg-cg-amber/15' : 'bg-cg-sage/15'}`}>
                                        {row.brandIcon ? (
                                            <BrandIcon name={row.brandIcon} size={24} />
                                        ) : Icon ? (
                                            <Icon className={`h-6 w-6 ${gold ? 'text-cg-amber' : 'text-cg-sage'}`} />
                                        ) : null}
                                    </div>
                                    <p className={`text-xs font-bold uppercase tracking-[0.18em] mb-3 ${gold ? 'text-cg-amber' : 'text-cg-sage'}`}>
                                        {row.eyebrow}
                                    </p>
                                    <h3
                                        className="text-2xl md:text-3xl text-foreground leading-tight mb-4"
                                        style={{ fontFamily: 'var(--font-serif)' }}
                                    >
                                        {row.title}
                                    </h3>
                                    <p className="text-lg text-gray-600 leading-relaxed">{row.body}</p>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </section>

            {/* BUILT FOR KIDS */}
            <section className="py-16 md:py-20 bg-cg-sand">
                <div className="max-w-5xl mx-auto px-6">
                    <h2
                        className="text-3xl md:text-4xl text-foreground mb-3 text-center"
                        style={{ fontFamily: 'var(--font-serif)' }}
                    >
                        Made for kids. <span className="text-cg-sage">Set up by you.</span>
                    </h2>
                    <p className="text-lg text-gray-600 max-w-2xl mx-auto text-center mb-12">
                        Simple enough for a preschooler, with the limits you choose.
                    </p>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
                        {MORE_FEATURES.map((f) => {
                            const Icon = f.icon;
                            return (
                                <div key={f.title} className="bg-white rounded-3xl p-7 shadow-sm">
                                    <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-5 ${f.color}`}>
                                        <Icon className="w-7 h-7" />
                                    </div>
                                    <h3 className="text-lg font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                                        {f.title}
                                    </h3>
                                    <p className="text-gray-600 leading-relaxed">{f.body}</p>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </section>

            {/* SAFETY — parent controls */}
            <section className="py-16 md:py-24 bg-white">
                <div className="max-w-5xl mx-auto px-6">
                    <div className="text-center max-w-2xl mx-auto mb-12">
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-cg-sage/10 rounded-full mb-5">
                            <Lock className="w-4 h-4 text-cg-sage" />
                            <span className="text-sm font-semibold text-cg-sage">You decide who, when and how long</span>
                        </div>
                        <h2
                            className="text-3xl md:text-4xl text-foreground mb-4"
                            style={{ fontFamily: 'var(--font-serif)' }}
                        >
                            Safe enough to say yes to the call
                        </h2>
                        <p className="text-lg text-gray-600">
                            KidSpace isn&apos;t open internet time. You choose who can call and when, so your kids get room to just be kids.
                        </p>
                    </div>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
                        {SAFETY.map((s) => {
                            const Icon = s.icon;
                            return (
                                <div key={s.title} className="bg-cg-sand rounded-3xl p-6 text-center">
                                    <div className="w-14 h-14 bg-cg-sage/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
                                        <Icon className="w-7 h-7 text-cg-sage" />
                                    </div>
                                    <h3 className="font-bold text-foreground mb-2">{s.title}</h3>
                                    <p className="text-sm text-gray-600 leading-relaxed">{s.body}</p>
                                </div>
                            );
                        })}
                    </div>

                    {/* Mid-page CTA */}
                    <div className="mt-12 text-center">
                        <PrimaryCta />
                        <p className="mt-4 text-sm text-gray-500">{RISK_REVERSAL}</p>
                    </div>
                </div>
            </section>

            {/* GRANDPARENTS / EXTENDED FAMILY */}
            <section className="pb-16 md:pb-20 bg-white">
                <div className="max-w-4xl mx-auto px-6">
                    <div className="bg-cg-amber-subtle rounded-3xl p-8 md:p-12 flex flex-col md:flex-row items-center gap-8">
                        <div className="w-20 h-20 bg-amber-100 rounded-2xl flex items-center justify-center flex-shrink-0">
                            <Users className="w-10 h-10 text-amber-600" />
                        </div>
                        <div>
                            <h2
                                className="text-2xl md:text-3xl text-foreground mb-3"
                                style={{ fontFamily: 'var(--font-serif)' }}
                            >
                                Grandparents can be part of it too
                            </h2>
                            <p className="text-gray-600 text-lg mb-4">
                                On the Complete plan, add grandparents, aunts or uncles to your child&apos;s Circle. They call and play together inside KidSpace, within the limits you set.
                            </p>
                            <Link
                                href="/grandparents"
                                className="inline-flex items-center text-cg-amber font-semibold hover:text-[#D4910F] transition-colors group"
                            >
                                See how it works for grandparents
                                <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* FAQ */}
            <section className="py-16 md:py-24 bg-cg-sand">
                <div className="max-w-3xl mx-auto px-6">
                    <h2
                        className="text-3xl text-foreground mb-10 text-center"
                        style={{ fontFamily: 'var(--font-serif)' }}
                    >
                        Common questions
                    </h2>

                    <Accordion type="single" collapsible className="w-full space-y-4">
                        {FAQS.map((f) => (
                            <AccordionItem key={f.value} value={f.value} className="bg-white rounded-2xl px-6 border-none shadow-sm data-[state=open]:pb-4">
                                <AccordionTrigger className="text-lg font-medium text-foreground hover:no-underline py-6">
                                    {f.q}
                                </AccordionTrigger>
                                <AccordionContent className="text-gray-600 leading-relaxed">
                                    {f.a}
                                </AccordionContent>
                            </AccordionItem>
                        ))}
                    </Accordion>
                </div>
            </section>

            {/* FINAL CTA */}
            <section className="py-20 bg-white">
                <div className="max-w-3xl mx-auto px-6 text-center">
                    <h2
                        className="text-3xl md:text-4xl text-foreground mb-6"
                        style={{ fontFamily: 'var(--font-serif)' }}
                    >
                        Be there for goodnight, whichever home they&apos;re in
                    </h2>
                    <p className="text-lg text-gray-600 mb-10 max-w-xl mx-auto">
                        Join early access and be among the first families to set up KidSpace.
                    </p>
                    <PrimaryCta size="xl" />
                    <p className="mt-4 text-sm text-gray-500 flex items-center justify-center gap-1.5">
                        <CheckCircle className="w-4 h-4 text-cg-sage" />
                        {RISK_REVERSAL}
                    </p>
                </div>
            </section>
        </div>
    );
}
