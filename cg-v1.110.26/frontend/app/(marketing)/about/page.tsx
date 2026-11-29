import { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Heart, Shield, Users, CheckCircle, MessageSquare, Calendar, DollarSign } from 'lucide-react';
import { DecorativeRules } from '@/components/marketing';

export const metadata: Metadata = {
  title: 'About CommonGround | Built by a co-parent',
  description:
    "CommonGround was built by a co-parent who couldn't find a tool that helped: calmer messages, a shared schedule and one place for the kids' costs.",
  alternates: { canonical: '/about' },
};

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-cg-sand via-white to-cg-mist">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <DecorativeRules variant="section" />

        <div className="max-w-5xl mx-auto px-6 py-16 sm:py-24 relative">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 mb-6">
              <div className="h-px w-12 bg-cg-amber" />
              <span className="text-sm font-medium text-cg-amber tracking-wide uppercase">
                About CommonGround
              </span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-serif text-foreground mb-6 leading-[1.1]" style={{ fontFamily: 'var(--font-serif)' }}>
              Built by a parent who couldn&apos;t find{' '}
              <span className="text-cg-sage">a tool that actually helped</span>
            </h1>

            <p className="text-lg sm:text-xl text-gray-600 leading-relaxed mb-8">
              CommonGround gives separated parents calmer messages, a schedule both sides can see,
              and one place for the kids&apos; costs, so your children stay out of the middle.
            </p>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <Link
                href="/early-access"
                className="inline-flex items-center justify-center px-8 py-4 bg-cg-sage text-white font-semibold rounded-full hover:bg-cg-sage-dark transition-colors shadow-lg hover:shadow-xl group"
              >
                Get early access
                <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
              </Link>
              <p className="text-sm text-gray-500">Free to join &middot; No card &middot; 30% off paid plans for 3 years</p>
            </div>
          </div>
        </div>
      </section>

      {/* The Problem */}
      <section className="max-w-5xl mx-auto px-6 py-12 sm:py-16">
        <div className="grid md:grid-cols-2 gap-12 items-center">
          <div>
            <div className="inline-flex items-center gap-2 mb-4">
              <Heart className="h-5 w-5 text-cg-amber" />
              <span className="text-sm font-semibold text-cg-amber uppercase tracking-wide">
                Why we exist
              </span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>
              Most co-parenting tools assume <span className="text-cg-amber">you already get along</span>
            </h2>
            <div className="space-y-4 text-gray-600 leading-relaxed">
              <p>
                Many families need more than a shared calendar. They need clear boundaries, a schedule
                that follows the agreement, and help keeping messages about the kids.
              </p>
              <p className="text-gray-700 font-medium">
                When the adults can&apos;t talk, the children feel it. That&apos;s why we built CommonGround.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10 shadow-sm">
              <MessageSquare className="h-6 w-6 text-cg-sage mb-3" />
              <p className="text-lg font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                Every text turns into an argument
              </p>
            </div>
            <div className="bg-white rounded-2xl p-6 border-2 border-cg-amber/10 shadow-sm">
              <Calendar className="h-6 w-6 text-cg-amber mb-3" />
              <p className="text-lg font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                You never know if pickup is at 5 or 6
              </p>
            </div>
            <div className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10 shadow-sm">
              <DollarSign className="h-6 w-6 text-cg-sage mb-3" />
              <p className="text-lg font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                You paid for soccer again, and you&apos;re still waiting
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* The Relief */}
      <section className="bg-gradient-to-br from-foreground to-cg-slate text-white py-16 sm:py-20 my-12 surface-dark">
        <div className="max-w-5xl mx-auto px-6">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <div className="inline-flex items-center gap-2 mb-4">
              <Shield className="h-5 w-5 text-cg-amber" />
              <span className="text-sm font-semibold text-cg-amber uppercase tracking-wide">
                Our approach
              </span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-serif mb-4" style={{ fontFamily: 'var(--font-serif)' }}>
              Less to argue about, <span className="text-cg-amber">more time for your kids</span>
            </h2>
            <p className="text-lg text-white/80">
              Set things up once. CommonGround keeps the messages calm, the schedule straight and the
              costs clear, and keeps a record of all of it.
            </p>
          </div>

          <div className="grid sm:grid-cols-3 gap-6">
            <div className="bg-white/10 rounded-2xl p-6 border border-white/20">
              <MessageSquare className="h-10 w-10 text-cg-amber mb-4" />
              <h3 className="text-xl font-semibold mb-2">Calmer messages</h3>
              <p className="text-white/70 text-sm">
                ARIA reviews each message before it sends and suggests calmer wording. You decide what
                to send.
              </p>
            </div>
            <div className="bg-white/10 rounded-2xl p-6 border border-white/20">
              <Calendar className="h-10 w-10 text-cg-amber mb-4" />
              <h3 className="text-xl font-semibold mb-2">A schedule that follows the agreement</h3>
              <p className="text-white/70 text-sm">
                Import your court order or build an agreement. Handoffs, holidays and reminders follow,
                with one-tap GPS check-in.
              </p>
            </div>
            <div className="bg-white/10 rounded-2xl p-6 border border-white/20">
              <CheckCircle className="h-10 w-10 text-cg-amber mb-4" />
              <h3 className="text-xl font-semibold mb-2">A record you can trust</h3>
              <p className="text-white/70 text-sm">
                Messages can&apos;t be deleted. Messages, handoffs and payments export as a court-ready
                PDF.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Founder Story */}
      <section className="bg-gradient-to-br from-foreground to-cg-slate text-white py-16 sm:py-20 my-12 surface-dark">
        <div className="max-w-5xl mx-auto px-6">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <div className="inline-flex items-center gap-2 mb-4">
              <Heart className="h-5 w-5 text-cg-amber" />
              <span className="text-sm font-semibold text-cg-amber uppercase tracking-wide">
                Our story
              </span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-serif mb-4" style={{ fontFamily: 'var(--font-serif)' }}>
              Why CommonGround <span className="text-cg-amber">exists</span>
            </h2>
          </div>

          <div className="grid md:grid-cols-[auto_1fr] gap-10 items-start max-w-4xl mx-auto">
            {/* Founder photo */}
            <div className="flex flex-col items-center gap-3 md:sticky md:top-8">
              <div className="h-40 w-40 rounded-full overflow-hidden shadow-xl border-4 border-white/20">
                <img
                  src="/images/website/thomasimage.PNG"
                  alt="Thomas Wilform with his children"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="text-center">
                <p className="text-white font-semibold text-lg">Thomas Wilform</p>
                <p className="text-white/60 text-sm">Founder &amp; CEO</p>
              </div>
            </div>

            {/* Story content */}
            <div className="space-y-5 text-white/85 leading-relaxed">
              <p>
                CommonGround didn&apos;t come from some boardroom. I built this out of real life. I&apos;m from
                Compton with 15+ years in business and tech, and when I went looking for co-parenting tools,
                everything out there was basically a fancy spreadsheet. Nothing actually helped. Most didn&apos;t
                even let you connect with your kid. Like, what&apos;s the point?
              </p>
              <p>
                I wanted tech that auto-schedules exchanges, handles payments, keeps agreements accessible,
                and actually makes co-parenting easier. I built KidSpace so I could watch movies with my son
                even when we weren&apos;t in the same room. That&apos;s the whole vibe. Fun meets function,
                heart meets practicality.
              </p>
              <p>
                I also run the Forever Forward Foundation, helping nonprofits get the IT infrastructure they
                need. Same energy. Technology should work for people, not the other way around. CommonGround
                was built to help parents actually parent better.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Our Principles */}
      <section className="max-w-5xl mx-auto px-6 py-12 sm:py-16">
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-2 mb-4">
            <Users className="h-5 w-5 text-cg-sage" />
            <span className="text-sm font-semibold text-cg-sage uppercase tracking-wide">
              What we believe
            </span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>
            What we <span className="text-cg-sage">won&apos;t compromise on</span>
          </h2>
        </div>

        <div className="grid md:grid-cols-2 gap-8">
          <div className="bg-gradient-to-br from-cg-mist to-white rounded-2xl p-8 border-2 border-cg-sage/10">
            <div className="flex items-start gap-4">
              <div className="h-10 w-10 rounded-full bg-cg-sage flex items-center justify-center flex-shrink-0">
                <Heart className="h-5 w-5 text-white" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-gray-900 mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  Children first, always
                </h3>
                <p className="text-gray-600 leading-relaxed">
                  Every feature starts with one question: will this help children feel safer?
                  If it doesn&apos;t serve the children, we don&apos;t build it.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-gradient-to-br from-cg-amber-subtle to-white rounded-2xl p-8 border-2 border-cg-amber/10">
            <div className="flex items-start gap-4">
              <div className="h-10 w-10 rounded-full bg-cg-amber flex items-center justify-center flex-shrink-0">
                <Shield className="h-5 w-5 text-white" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-gray-900 mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  Peace through structure
                </h3>
                <p className="text-gray-600 leading-relaxed">
                  Clear boundaries and steady routines give families stability.
                  Structure protects everyone, especially the kids.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-gradient-to-br from-cg-mist to-white rounded-2xl p-8 border-2 border-cg-sage/10">
            <div className="flex items-start gap-4">
              <div className="h-10 w-10 rounded-full bg-cg-sage flex items-center justify-center flex-shrink-0">
                <CheckCircle className="h-5 w-5 text-white" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-gray-900 mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  Clarity over confusion
                </h3>
                <p className="text-gray-600 leading-relaxed">
                  Timestamped messages, GPS check-ins at handoffs, payment receipts.
                  Facts both parents can rely on.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-gradient-to-br from-cg-amber-subtle to-white rounded-2xl p-8 border-2 border-cg-amber/10">
            <div className="flex items-start gap-4">
              <div className="h-10 w-10 rounded-full bg-cg-amber flex items-center justify-center flex-shrink-0">
                <Users className="h-5 w-5 text-white" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-gray-900 mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  No judgment, just support
                </h3>
                <p className="text-gray-600 leading-relaxed">
                  We don&apos;t take sides. Every family&apos;s situation is different,
                  and you&apos;re welcome here however you got here.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="max-w-4xl mx-auto px-6 py-16 sm:py-20 text-center">
        <div className="max-w-2xl mx-auto">
          <h2 className="text-3xl sm:text-4xl font-serif text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>
            Your kids deserve calmer days.{' '}
            <span className="text-cg-amber">You can start on your own.</span>
          </h2>
          <p className="text-lg text-gray-600 mb-8 leading-relaxed">
            Join early access for free. When your account opens, you can set things up alone and
            invite the other parent when you&apos;re ready.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href="/early-access"
              className="inline-flex items-center justify-center px-8 py-4 bg-cg-sage text-white font-semibold rounded-full hover:bg-cg-sage-dark transition-colors shadow-lg hover:shadow-xl group"
            >
              Get early access
              <ArrowRight className="ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" />
            </Link>
            <Link
              href="/how-it-works"
              className="inline-flex items-center justify-center px-8 py-4 bg-white text-cg-sage font-semibold rounded-full hover:bg-gray-50 transition-colors border-2 border-cg-sage"
            >
              See how it works
            </Link>
          </div>
          <p className="text-sm text-gray-500 mt-6">
            Free to join &middot; No card &middot; 30% off paid plans for 3 years
          </p>
          <p className="text-sm text-gray-400 mt-3">
            Family law professional?{' '}
            <Link href="/professionals" className="text-cg-sage hover:underline">
              See how the professional portal works
            </Link>.
          </p>
        </div>
      </section>
    </div>
  );
}
