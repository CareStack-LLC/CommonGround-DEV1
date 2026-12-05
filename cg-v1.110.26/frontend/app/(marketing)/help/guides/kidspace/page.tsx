import Link from 'next/link';
import {
  Heart,
  ArrowRight,
  CheckCircle2,
  Play,
  Lightbulb,
  Video,
  BookOpen,
  Tv,
  Gamepad2,
  Users,
  Shield,
  Sparkles,
  UserPlus,
  Settings,
} from 'lucide-react';

export const metadata = {
  title: 'KidSpace Guide | CommonGround Help Center',
  description:
    'Learn how to set up KidSpace for your child, use video calls, books and videos, Watch Together, Play Together, and manage Circle contacts.',
};

const tocItems = [
  { id: 'what-is-kidspace', label: 'What is KidSpace?' },
  { id: 'setting-up', label: 'Setting up for your child' },
  { id: 'video-calls', label: 'Video calls' },
  { id: 'read-together', label: 'Books and videos' },
  { id: 'watch-together', label: 'Watch Together' },
  { id: 'play-together', label: 'Play Together' },
  { id: 'my-circle', label: 'Circle' },
  { id: 'aria-safety', label: 'ARIA safety checks' },
  { id: 'plans-pricing', label: 'Plans & availability' },
];

export default function KidSpaceGuidePage() {
  return (
    <article className="pb-16 lg:pb-24">
      {/* Hero */}
      <section className="pt-10 pb-8 lg:pt-14 lg:pb-10">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <div className="w-14 h-14 rounded-2xl bg-cg-sage/10 flex items-center justify-center mx-auto mb-5">
            <Heart className="w-7 h-7 text-cg-sage" />
          </div>
          <h1
            className="text-3xl sm:text-4xl text-foreground mb-3"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            <span className="text-cg-sage">KidSpace</span>
          </h1>
          <p className="text-lg text-gray-600 max-w-xl mx-auto">
            A space for children ages 3 to 12 to stay close to each parent through video calls, games, books and videos, with contacts and limits you set.
          </p>
        </div>
      </section>

      <div className="max-w-3xl mx-auto px-6">
        {/* Table of Contents */}
        <nav className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 mb-10">
          <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">In this guide</h2>
          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
            {tocItems.map((item) => (
              <li key={item.id}>
                <a href={`#${item.id}`} className="text-foreground hover:text-cg-sage text-sm transition-colors">
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {/* What is KidSpace? */}
        <section id="what-is-kidspace" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <Sparkles className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              What is KidSpace?
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            KidSpace is a child-friendly space within CommonGround for children ages 3 to 12. It helps kids stay close to each parent when they are apart, through video calls, games played together on a call, and a small, age-filtered library of videos and books.
          </p>
          <p className="text-gray-600 leading-relaxed">
            ARIA checks your child&apos;s messages before they are delivered, and checks calls with Circle contacts live. Calls between you and your child are supervised only when a court or both parents turn supervision on. Parents choose which activities are available, who can contact their child, and when calls can take place.
          </p>
        </section>

        {/* Setting Up */}
        <section id="setting-up" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <Settings className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Setting up for your child
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            Before your child can use KidSpace, you need to create their profile and configure their settings.
          </p>
          <ol className="space-y-3 mb-6">
            {[
              'Navigate to KidSpace from your family file dashboard.',
              'Create a child profile with their name, age, and an optional avatar.',
              'The library shows titles for your child\'s age. You can hide any title.',
              'Choose which activities are available (video calls, games, books and videos).',
              'Configure calling hours to define when video calls are allowed.',
              'Give consent. One parent can set up KidSpace and give consent; the other parent can join later.',
            ].map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-cg-sage/10 text-cg-sage text-sm font-semibold flex items-center justify-center">
                  {i + 1}
                </span>
                <span className="text-gray-600 text-sm leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
          <div className="bg-cg-amber/5 border-l-4 border-cg-amber rounded-lg px-5 py-4">
            <div className="flex gap-2 items-start">
              <Lightbulb className="w-4 h-4 text-cg-amber mt-0.5 flex-shrink-0" />
              <p className="text-sm text-gray-700">
                <strong>Tip:</strong> Involve your child in choosing their avatar. It helps them feel ownership over their space and makes them more excited to use it.
              </p>
            </div>
          </div>
        </section>

        {/* Video Calls */}
        <section id="video-calls" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <Video className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Video calls
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            KidSpace video calls let your child have face-to-face time with their other parent. Calls happen inside KidSpace, within the hours and limits you set.
          </p>
          <ul className="space-y-2 mb-4">
            {[
              'Start a call from the KidSpace dashboard during allowed calling hours.',
              'Set calling windows so calls only happen at agreed-upon times.',
              'Choose how long calls can last.',
              'The activity log shows who called and when.',
              'Both parents can see the call history.',
            ].map((item, i) => (
              <li key={i} className="flex gap-2 text-sm text-gray-600">
                <CheckCircle2 className="w-4 h-4 text-cg-sage mt-0.5 flex-shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="bg-cg-amber/5 border-l-4 border-cg-amber rounded-lg px-5 py-4">
            <div className="flex gap-2 items-start">
              <Lightbulb className="w-4 h-4 text-cg-amber mt-0.5 flex-shrink-0" />
              <p className="text-sm text-gray-700">
                <strong>Tip:</strong> Consistent call schedules help children feel secure. Try to keep video call times predictable, even if the duration varies.
              </p>
            </div>
          </div>
        </section>

        {/* Read Together */}
        <section id="read-together" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <BookOpen className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Books and videos
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            KidSpace has a small, age-filtered library of videos and books. Your child only sees titles for their age, and you can hide any title.
          </p>
          <p className="text-gray-600 leading-relaxed">
            Your child can read or watch on their own. On the Complete plan, you can also open a book together in Watch Together, so you both see the same page while you read aloud on the call.
          </p>
        </section>

        {/* Watch Together */}
        <section id="watch-together" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <Tv className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Watch Together
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            Watch Together is part of the Complete plan. It lets a parent and child watch a video from the KidSpace library at the same time. Playback stays in step, so you both see the same moment.
          </p>
          <p className="text-gray-600 leading-relaxed">
            You can talk about it on the call while you watch, even when you are in different homes.
          </p>
        </section>

        {/* Play Together */}
        <section id="play-together" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <Gamepad2 className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Play Together
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            Play Together lets you and your child play a game during a call. Your move shows up on their screen. Games include Question Jar, Story Stones, Spot It Together, Solar Sprint, Puck Pond, River Run, Jigsaw Together, Word Hunt, Bridge Builder, Colour Mixers, Tic Tac Toe, Four in a Row, Checkers, Dots and Boxes and Memory Match.
          </p>
          <p className="text-gray-600 leading-relaxed">
            Some games are played as a team, like River Run and Spot It Together. Others, like Checkers and Four in a Row, are one against one.
          </p>
        </section>

        {/* My Circle */}
        <section id="my-circle" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <UserPlus className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Circle
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            On the Complete plan, Circle lets you add trusted family members, like grandparents, aunts, and uncles, as approved contacts who can call and chat with your child in KidSpace. Who has to approve a new contact follows your family setting: both parents by default.
          </p>
          <div className="bg-white rounded-xl border border-gray-100 p-5 mb-4">
            <h3 className="text-sm font-semibold text-foreground mb-3">Circle limits</h3>
            <div className="space-y-2">
              <div className="flex justify-between items-center text-sm">
                <span className="text-gray-600">Complete plan ($34.99/mo)</span>
                <span className="font-medium text-foreground">Up to 5 trusted contacts</span>
              </div>
              <div className="border-t border-gray-50" />
              <div className="flex justify-between items-center text-sm">
                <span className="text-gray-600">Call length</span>
                <span className="font-medium text-foreground">Set by parents</span>
              </div>
            </div>
            <p className="text-xs text-gray-500 mt-3">You can remove any contact at any time.</p>
          </div>
          <div className="bg-cg-amber/5 border-l-4 border-cg-amber rounded-lg px-5 py-4">
            <div className="flex gap-2 items-start">
              <Lightbulb className="w-4 h-4 text-cg-amber mt-0.5 flex-shrink-0" />
              <p className="text-sm text-gray-700">
                <strong>Tip:</strong> Adding grandparents to Circle can provide your child with additional emotional support and help maintain important family bonds during the transition.
              </p>
            </div>
          </div>
        </section>

        {/* ARIA Safety Monitoring */}
        <section id="aria-safety" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <Shield className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              ARIA safety checks
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            Here is what ARIA checks in KidSpace today, and what it does not.
          </p>
          <ul className="space-y-2 mb-4">
            {[
              'Your child\'s messages are checked before they are delivered.',
              'Calls with Circle contacts are checked live. Parents are notified when ARIA flags something.',
              'Calls between you and your child are supervised only when a court or both parents turn supervision on.',
              'Calls are not recorded by default. Our policy allows a recording only when safety checks flag a call or a court order requires it, kept for 30 days. Recording is not switched on yet, so no calls are recorded today.',
            ].map((item, i) => (
              <li key={i} className="flex gap-2 text-sm text-gray-600">
                <CheckCircle2 className="w-4 h-4 text-cg-sage mt-0.5 flex-shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Plans & Availability */}
        <section id="plans-pricing" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-3 mb-4">
            <Users className="w-5 h-5 text-cg-sage" />
            <h2
              className="text-2xl text-foreground"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              Plans & availability
            </h2>
          </div>
          <p className="text-gray-600 leading-relaxed mb-4">
            KidSpace comes with the Plus plan. Complete adds Circle, Watch Together and supervised visits.
          </p>
          <div className="bg-white rounded-xl border border-gray-100 p-5 mb-4">
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground mb-1">Plus &mdash; $17.99/month</h3>
                <p className="text-xs text-gray-500">Your child&apos;s own login, chat and video calls with you, Play Together, the age-filtered library of videos and books, and screen time controls.</p>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground mb-1">Complete &mdash; $34.99/month</h3>
                <p className="text-xs text-gray-500">Everything in Plus, plus Circle (up to 5 approved contacts, like grandparents), Watch Together, and supervised visits.</p>
              </div>
            </div>
          </div>
          <div className="bg-cg-amber/5 border-l-4 border-cg-amber rounded-lg px-5 py-4">
            <div className="flex gap-2 items-start">
              <Lightbulb className="w-4 h-4 text-cg-amber mt-0.5 flex-shrink-0" />
              <p className="text-sm text-gray-700">
                <strong>Tip:</strong> On Complete, add grandparents, aunts, and uncles to Circle so your child stays close to everyone who loves them.
              </p>
            </div>
          </div>
        </section>

        {/* Video Placeholder */}
        <div className="bg-gradient-to-br from-foreground to-cg-slate rounded-2xl p-8 text-center text-white mb-12 surface-dark">
          <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center mx-auto mb-4">
            <Play className="w-7 h-7 text-white" />
          </div>
          <h3
            className="text-xl mb-2"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            KidSpace walkthrough
          </h3>
          <p className="text-white/70 text-sm">Video walkthrough coming soon</p>
        </div>

        {/* Related Guides */}
        <section className="mb-12">
          <h2
            className="text-xl text-foreground mb-5"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Related guides
          </h2>
          <div className="grid sm:grid-cols-2 gap-4">
            {[
              { title: 'Messaging & ARIA', desc: 'Learn how ARIA monitors and assists communication.', href: '/help/guides/messaging-aria' },
              { title: 'Privacy & Security', desc: 'Understand how your child\'s data is protected.', href: '/help/guides/privacy-security' },
              { title: 'Account & Billing', desc: 'Manage your plan and upgrade for more KidSpace features.', href: '/help/guides/account-billing' },
              { title: 'Calendar & Scheduling', desc: 'Coordinate KidSpace time with your custody schedule.', href: '/help/guides/calendar-scheduling' },
            ].map((guide) => (
              <Link
                key={guide.href}
                href={guide.href}
                className="group bg-white rounded-xl border border-gray-100 p-4 hover:shadow-md transition-all"
              >
                <h3 className="text-foreground font-medium text-sm mb-1 group-hover:text-cg-sage transition-colors">
                  {guide.title}
                </h3>
                <p className="text-xs text-gray-500">{guide.desc}</p>
              </Link>
            ))}
          </div>
        </section>

        {/* Still Need Help CTA */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center">
          <h2
            className="text-xl text-foreground mb-2"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Still need help?
          </h2>
          <p className="text-gray-600 text-sm mb-5">
            Our support team can help you set up KidSpace or troubleshoot any issues.
          </p>
          <Link
            href="/help/contact"
            className="inline-flex items-center gap-2 bg-cg-sage text-white px-6 py-2.5 rounded-lg text-sm font-medium hover:bg-cg-sage-dark transition-colors"
          >
            Contact support
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </article>
  );
}
