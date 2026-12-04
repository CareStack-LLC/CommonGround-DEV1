import Link from 'next/link';
import { Shield, Lock, Eye, Server, Check, Baby } from 'lucide-react';
import {
  CHILD_DATA_COLLECTED,
  OPERATOR_ADDRESS,
  OPERATOR_NAME,
  POLICY_EFFECTIVE_DATE,
  PRIVACY_EMAIL,
  RETENTION_SCHEDULE,
  SUBPROCESSORS,
} from './_data';

/**
 * Privacy Policy page.
 *
 * Draft for counsel review. Not legal advice.
 *
 * Every statement here should be true of the code. Sources:
 *   docs/legal/DATA_RETENTION_POLICY.md, docs/legal/SUBPROCESSORS.md,
 *   docs/legal/INFORMATION_SECURITY_PROGRAM.md, docs/legal/COPPA_COMPLIANCE_CHECKLIST.md.
 * The retention table and vendor list come from ./_data.ts so this page and
 * /legal/children can't drift apart.
 */

const dataCategories = [
  {
    title: 'Account information',
    items: ['Name, email, phone number', 'Password (stored only as a bcrypt hash, by Supabase Auth)', 'Profile preferences'],
  },
  {
    title: 'Family file',
    items: [
      'Your children’s details that you choose to enter (name, date of birth, school, health and care notes)',
      'Co-parent information',
      'Custody arrangements and schedules',
    ],
  },
  {
    title: 'Communications',
    items: [
      'Messages between parents',
      'ARIA tone checks and suggestions, and whether you used them (kept with the message record)',
      'Messages with professionals you invite',
    ],
  },
  {
    title: 'Financial data',
    items: ['Expense records', 'Payment details (held by Stripe, not by us)', 'Reimbursement history'],
  },
  {
    title: 'Usage data',
    items: ['Features used', 'Sign-in times', 'Device and browser type'],
  },
  {
    title: 'Location data',
    items: ['Custody-exchange check-in location', 'Only when you turn check-ins on'],
  },
];

const securityMeasures = [
  { label: 'Encryption in transit', value: 'HTTPS (TLS) everywhere' },
  { label: 'Encryption at rest', value: 'Database, files and backups, by our hosting providers' },
  { label: 'Sensitive child details', value: 'Extra field-level encryption' },
  { label: 'Passwords and child PINs', value: 'Stored only as bcrypt hashes' },
  { label: 'Two-step sign-in', value: 'Available for parents (authenticator app)' },
  { label: 'Access controls', value: 'Role-based; family-file members only' },
  { label: 'Audit logging', value: 'Security-relevant and staff actions' },
  { label: 'Rate limits', value: 'On sign-in, PINs, payments, exports' },
];

const neverDo = [
  'We never sell your or your children’s personal information',
  'We never use personal information for advertising',
  'We never track children across websites or build profiles of them',
  'We never let our vendors use your data to train their AI models',
  'We never share data with third parties except the service providers listed below, people you invite, or where the law requires it',
];

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2
      className="text-3xl font-serif text-foreground mb-8 text-center"
      style={{ fontFamily: 'var(--font-serif)' }}
    >
      {children}
    </h2>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10">
      <h3 className="font-semibold text-foreground mb-2">{title}</h3>
      <div className="text-gray-600 text-sm space-y-2">{children}</div>
    </div>
  );
}

function MailLink({ email = PRIVACY_EMAIL }: { email?: string }) {
  return (
    <a href={`mailto:${email}`} className="text-cg-sage font-medium hover:underline">
      {email}
    </a>
  );
}

export function PrivacyPolicyContent() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-cg-sand via-white to-cg-mist">
      {/* Hero */}
      <section className="pt-24 pb-16 sm:pt-32 sm:pb-20">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-cg-sage/10 to-cg-sage/5 rounded-2xl mb-6">
            <Shield className="w-8 h-8 text-cg-sage" />
          </div>
          <h1
            className="text-4xl sm:text-5xl lg:text-6xl font-serif text-foreground mb-4 leading-[1.1]"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Privacy <span className="text-cg-amber">Policy</span>
          </h1>
          <p className="text-lg text-gray-600 mb-2">
            What we collect, why, who we share it with, and the choices you have.
          </p>
          <p className="text-sm text-gray-400">Last updated: {POLICY_EFFECTIVE_DATE}</p>
          <p className="text-sm text-gray-600 mt-4">
            Have children using KidSpace? Read the short{' '}
            <Link href="/legal/children" className="text-cg-sage font-medium hover:underline">
              Children&apos;s Privacy Notice
            </Link>{' '}
            or jump to{' '}
            <a href="#childrens-privacy" className="text-cg-sage font-medium hover:underline">
              Children&apos;s Privacy (COPPA)
            </a>
            .
          </p>
        </div>
      </section>

      {/* Our Commitment */}
      <section className="py-12 -mt-8">
        <div className="max-w-4xl mx-auto px-6">
          <div className="bg-gradient-to-br from-cg-sage to-cg-slate rounded-3xl p-8 text-white">
            <h2 className="text-2xl font-serif mb-4" style={{ fontFamily: 'var(--font-serif)' }}>
              Our commitment to you
            </h2>
            <p className="text-white/80 mb-6">
              CommonGround holds sensitive family information. We collect only what we need to run
              the service, protect it in transit and at rest, and give parents control over their
              children&apos;s data.
            </p>
            <div className="grid sm:grid-cols-3 gap-4">
              {[
                { icon: Lock, text: 'Encrypted in transit and at rest' },
                { icon: Eye, text: 'Parents control children’s data' },
                { icon: Server, text: 'Never sold, never used for ads' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.text} className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center">
                      <Icon className="w-5 h-5 text-cg-amber" />
                    </div>
                    <span className="text-sm text-white/90">{item.text}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Who we are */}
      <section className="py-12">
        <div className="max-w-4xl mx-auto px-6">
          <Card title="Who we are">
            <p>
              CommonGround is operated by {OPERATOR_NAME}, {OPERATOR_ADDRESS}. For any privacy
              question or request, email <MailLink />.
            </p>
          </Card>
        </div>
      </section>

      {/* What We Collect */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-6">
          <h2
            className="text-3xl font-serif text-foreground mb-4 text-center"
            style={{ fontFamily: 'var(--font-serif)' }}
          >
            Information we <span className="text-cg-amber">collect</span> from adults
          </h2>
          <p className="text-gray-600 text-center mb-12 max-w-2xl mx-auto">
            From parents, Circle contacts and professionals. What we collect from children in
            KidSpace is described in{' '}
            <a href="#childrens-privacy" className="text-cg-sage hover:underline">
              Children&apos;s Privacy
            </a>
            .
          </p>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {dataCategories.map((category) => (
              <div
                key={category.title}
                className="bg-gradient-to-br from-cg-mist to-white rounded-2xl p-6 border-2 border-cg-sage/10"
              >
                <h3 className="font-semibold text-foreground mb-3" style={{ fontFamily: 'var(--font-serif)' }}>
                  {category.title}
                </h3>
                <ul className="space-y-2">
                  {category.items.map((item) => (
                    <li key={item} className="text-sm text-gray-600 flex items-start gap-2">
                      <span className="text-cg-sage mt-1">•</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How We Use It */}
      <section className="py-16 sm:py-20">
        <div className="max-w-4xl mx-auto px-6">
          <SectionTitle>
            How we <span className="text-cg-amber">use</span> your information
          </SectionTitle>

          <div className="space-y-4">
            {[
              { title: 'Provide the service', desc: 'Messaging, scheduling, agreements, expenses, KidSpace and calls.' },
              { title: 'Power ARIA', desc: 'Check the tone of messages and suggest calmer wording. Message text is sent to an AI provider (OpenAI or Anthropic) for this check.' },
              { title: 'Keep children safe', desc: 'Automated safety checks of messages, images and monitored calls, and alerts to parents.' },
              { title: 'Create court documents', desc: 'Build verified exports when you ask for them.' },
              { title: 'Send notifications', desc: 'Messages, schedule changes and other updates you have turned on.' },
              { title: 'Protect the service', desc: 'Detect and prevent fraud, abuse and unauthorised access.' },
              { title: 'Meet legal duties', desc: 'Respond to valid legal requests and court orders.' },
            ].map((item) => (
              <div
                key={item.title}
                className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10 hover:border-cg-sage/30 transition-colors"
              >
                <h3 className="font-semibold text-foreground mb-1">{item.title}</h3>
                <p className="text-gray-600 text-sm">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* What We NEVER Do */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-4xl mx-auto px-6">
          <SectionTitle>
            What we <span className="text-cg-amber">never</span> do
          </SectionTitle>

          <div className="bg-gradient-to-br from-red-50 to-white rounded-3xl p-8 border-2 border-red-100">
            <ul className="space-y-4">
              {neverDo.map((item) => (
                <li key={item} className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                    <span className="text-red-500 font-bold text-sm" aria-hidden="true">✕</span>
                  </div>
                  <span className="text-foreground font-medium">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Data Sharing */}
      <section className="py-16 sm:py-20">
        <div className="max-w-4xl mx-auto px-6">
          <SectionTitle>
            Who can <span className="text-cg-amber">access</span> your data
          </SectionTitle>

          <div className="space-y-6">
            <Card title="Your co-parent">
              <p>
                Messages, shared calendars, agreements and expense records are visible to both
                parents on the family file. This is core to how CommonGround works.
              </p>
            </Card>

            <Card title="Professionals you invite">
              <p>
                Attorneys, guardians ad litem and mediators you invite see case information according
                to the permissions you set. Their access is recorded in an access log and you can
                remove it at any time.
              </p>
            </Card>

            <Card title="Circle contacts">
              <p>
                Adults a parent has approved (for example grandparents) can message and call the
                child. They see only their own conversations and calls with that child.
              </p>
            </Card>

            <Card title="CommonGround staff">
              <p>
                A small number of staff can access accounts for support, safety review, or legal
                reasons. Staff sign-ins as a user are short-lived and every session is recorded.
              </p>
            </Card>

            <div className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10">
              <h3 className="font-semibold text-foreground mb-2">Service providers</h3>
              <p className="text-gray-600 text-sm mb-4">
                These companies process data for us, only to provide the service. They may not sell
                it, use it for advertising, or use it to train AI models.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <caption className="sr-only">Service providers and what they do</caption>
                  <thead>
                    <tr className="border-b border-cg-sage/20 text-foreground">
                      <th scope="col" className="py-2 pr-4 font-semibold">Provider</th>
                      <th scope="col" className="py-2 pr-4 font-semibold">What they do</th>
                      <th scope="col" className="py-2 font-semibold">Children&apos;s data</th>
                    </tr>
                  </thead>
                  <tbody className="text-gray-600">
                    {SUBPROCESSORS.map((p) => (
                      <tr key={p.name} className="border-b border-cg-sage/10 align-top">
                        <th scope="row" className="py-2 pr-4 font-medium text-foreground">{p.name}</th>
                        <td className="py-2 pr-4">{p.role}</td>
                        <td className="py-2">{p.childData}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <Card title="Legal requirements">
              <p>
                We may disclose information when the law or a court order requires it, or to protect
                someone&apos;s safety. We will tell you when the law allows.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Children's Privacy (COPPA) */}
      <section id="childrens-privacy" className="py-16 sm:py-20 bg-white scroll-mt-24">
        <div className="max-w-4xl mx-auto px-6">
          <div className="flex justify-center mb-4">
            <div className="w-12 h-12 rounded-xl bg-cg-sage/10 flex items-center justify-center">
              <Baby className="w-6 h-6 text-cg-sage" />
            </div>
          </div>
          <SectionTitle>
            Children&apos;s <span className="text-cg-amber">Privacy</span> (COPPA)
          </SectionTitle>

          <div className="space-y-6">
            <Card title="Who this covers">
              <p>
                KidSpace is the part of CommonGround that children use, including children under 13.
                It lets a child message and call people their parents have approved, watch videos
                from our library, and see their chores and calendar. This section explains how we
                follow the Children&apos;s Online Privacy Protection Act (COPPA).
              </p>
              <p>
                Operator: {OPERATOR_NAME}, {OPERATOR_ADDRESS}. Email: <MailLink />.
              </p>
            </Card>

            <Card title="Parents first: consent before KidSpace opens">
              <p>
                Children can&apos;t sign up by themselves. A parent on the family file creates the
                child&apos;s KidSpace profile, and KidSpace stays closed until a parent gives
                verifiable consent.
              </p>
              <p>
                To verify that consent comes from an adult parent, we charge $0.50 to the
                parent&apos;s card through Stripe and refund it straight away. The card holder&apos;s
                bank shows the charge and the refund. We never see the full card number. A parent
                with an active paid subscription can use that instead.
              </p>
              <p>
                We don&apos;t disclose children&apos;s information to third parties other than the
                service providers needed to run KidSpace. If that ever changes, we will ask parents
                for separate consent first.
              </p>
            </Card>

            <div className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10">
              <h3 className="font-semibold text-foreground mb-2">What we collect from children, and why</h3>
              <ul className="space-y-3 text-sm text-gray-600">
                {CHILD_DATA_COLLECTED.map((row) => (
                  <li key={row.item}>
                    <span className="font-medium text-foreground">{row.item}.</span> {row.why}
                  </li>
                ))}
              </ul>
              <p className="text-sm text-gray-600 mt-4">
                KidSpace doesn&apos;t ask children for their full name, address, phone number, email,
                school or precise location, and we don&apos;t need more information than this for a child
                to take part. We don&apos;t collect information about a child&apos;s activity across
                other websites or apps.
              </p>
              <p className="text-sm text-gray-600 mt-2">
                Separately, parents can enter details about a child in the family file (for example
                date of birth, school, health and care notes). That comes from the parent, not the
                child, and is visible to the parents on the family file.
              </p>
            </div>

            <Card title="How we use children's information">
              <p>
                Only to run KidSpace for that child: delivering messages and calls, applying the
                limits parents set, and keeping the child safe. Messages, images, and the
                adult&apos;s side of monitored calls are checked by automated safety systems; the
                child&apos;s own microphone is not sent for transcription.
              </p>
              <p>
                We don&apos;t use children&apos;s information for advertising, behavioural tracking,
                or profiling, and we don&apos;t sell it.
              </p>
            </Card>

            <Card title="Who we share it with">
              <ul className="space-y-1">
                <li>• The parents on the child&apos;s family file.</li>
                <li>• Circle contacts the parent(s) approved: only their own messages and calls with the child. Circle contacts must be adults.</li>
                <li>
                  • The service providers listed above, each limited to its role. Google Analytics is
                  never loaded on child screens; Sentry collects no IP addresses and no screen
                  recordings there; Mux receives no child identifiers.
                </li>
                <li>• Law enforcement or a court, only where the law requires it or a child is at risk.</li>
              </ul>
            </Card>

            <Card title="Your rights as a parent">
              <ul className="space-y-1">
                <li>• <strong>Review</strong> your child&apos;s information in the app at any time.</li>
                <li>• <strong>Download</strong> a copy of your child&apos;s data from the app.</li>
                <li>• <strong>Delete</strong> your child&apos;s data from the app. Deletion is finished within 30 days.</li>
                <li>• <strong>Withdraw consent.</strong> KidSpace access stops straight away and your child&apos;s data is then deleted.</li>
                <li>• <strong>Refuse further collection</strong> while keeping your own account.</li>
              </ul>
              <p>
                You can also email <MailLink />. We reply within 5 business days and complete
                requests within 30 days. We check that you are a parent on the family file before we
                act.
              </p>
            </Card>

            <Card title="How long we keep it">
              <p>
                Children&apos;s data is kept only as long as needed, then deleted. Call recordings
                are made only when a call is flagged or a court order requires it, and are kept 30
                days unless needed for an open safety review or legal hold. The full schedule is in{' '}
                <a href="#retention" className="text-cg-sage hover:underline">
                  Data retention
                </a>
                .
              </p>
            </Card>

            <Card title="How we protect it">
              <p>
                We keep a written information security program with a named coordinator, yearly
                risk assessments, and vendor reviews. Children&apos;s data is encrypted in transit
                and at rest; sensitive child details get extra field-level encryption; PINs are
                stored only as hashes; and access is limited to the parents and approved people on
                that child&apos;s family file.
              </p>
            </Card>

            <Card title="Changes to this section">
              <p>
                If we want to collect or use children&apos;s information in a materially different
                way, we will ask parents for new consent first.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Security */}
      <section className="py-16 sm:py-20">
        <div className="max-w-4xl mx-auto px-6">
          <SectionTitle>
            How we <span className="text-cg-amber">protect</span> your data
          </SectionTitle>

          <div className="bg-gradient-to-br from-cg-sage to-cg-slate rounded-3xl p-8 text-white">
            <dl className="grid sm:grid-cols-2 gap-4">
              {securityMeasures.map((measure) => (
                <div key={measure.label} className="flex flex-col border-b border-white/20 pb-3">
                  <dt className="text-white/70 text-sm">{measure.label}</dt>
                  <dd className="font-semibold">{measure.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="text-sm text-gray-600 mt-4 text-center">
            No system is perfectly secure. If something goes wrong, we will tell affected families
            without undue delay.
          </p>
        </div>
      </section>

      {/* Your Rights */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-4xl mx-auto px-6">
          <SectionTitle>
            Your <span className="text-cg-amber">rights</span>
          </SectionTitle>

          <div className="grid sm:grid-cols-2 gap-4">
            {[
              { title: 'Access', desc: 'Get a copy of your personal data' },
              { title: 'Correction', desc: 'Fix inaccurate or incomplete information' },
              { title: 'Deletion', desc: 'Delete your account. Personal data is erased within 30 days; see retention for shared co-parent records' },
              { title: 'Export', desc: 'Download your data in a portable format' },
              { title: 'Opt out', desc: 'Turn off optional features like location check-ins and marketing email' },
              { title: 'Withdraw consent', desc: 'Withdraw consent you gave, including for your child’s KidSpace' },
            ].map((right) => (
              <div key={right.title} className="bg-white rounded-2xl p-5 border-2 border-cg-sage/10">
                <div className="flex items-center gap-2 mb-1">
                  <Check className="w-5 h-5 text-cg-sage" />
                  <h3 className="font-semibold text-foreground">{right.title}</h3>
                </div>
                <p className="text-gray-600 text-sm pl-7">{right.desc}</p>
              </div>
            ))}
          </div>

          <p className="text-center text-gray-600 mt-8">
            To use these rights, email <MailLink />.
          </p>
        </div>
      </section>

      {/* Data Retention */}
      <section id="retention" className="py-16 sm:py-20 scroll-mt-24">
        <div className="max-w-4xl mx-auto px-6">
          <SectionTitle>
            Data <span className="text-cg-amber">retention</span>
          </SectionTitle>

          <div className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <caption className="sr-only">How long we keep each kind of data</caption>
              <thead>
                <tr className="border-b border-cg-sage/20 text-foreground">
                  <th scope="col" className="py-2 pr-4 font-semibold">Data</th>
                  <th scope="col" className="py-2 font-semibold">How long we keep it</th>
                </tr>
              </thead>
              <tbody className="text-gray-600">
                {RETENTION_SCHEDULE.map((row) => (
                  <tr key={row.data} className="border-b border-cg-sage/10 align-top">
                    <th scope="row" className="py-2 pr-4 font-medium text-foreground">{row.data}</th>
                    <td className="py-2">{row.kept}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-4 mt-6">
            <Card title="Why co-parent records are kept longer">
              <p>
                Messages and agreements between co-parents are a shared record that both parents
                rely on, often in family court. Each one carries a tamper-evident fingerprint, so
                deleting entries would break the record for the other parent. Custody matters can
                come back to court while children are growing up, so we keep these records while the
                family file is active and for 7 years after it closes. If you delete your account,
                your profile details are erased within 30 days; messages you already sent stay in
                the shared record under &quot;Deleted user&quot;.
              </p>
            </Card>
            <Card title="Legal holds">
              <p>
                If a court order or legal process requires us to keep something, we keep only those
                items, only while the hold lasts.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Special Provisions */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-4xl mx-auto px-6">
          <SectionTitle>
            Other <span className="text-cg-amber">provisions</span>
          </SectionTitle>

          <div className="space-y-6">
            <Card title="California residents (CCPA)">
              <ul className="space-y-1">
                <li>• Right to know what personal information we collect</li>
                <li>• Right to delete personal information</li>
                <li>• Right to opt out of sale or sharing (we don&apos;t sell or share it for advertising)</li>
                <li>• Right to non-discrimination for using your privacy rights</li>
              </ul>
            </Card>

            <Card title="International users">
              <p>
                CommonGround is based in the United States, and your information is processed in the
                United States.
              </p>
            </Card>

            <div className="bg-white rounded-2xl p-6 border-2 border-cg-sage/10">
              <h3 className="font-semibold text-foreground mb-2">European users (GDPR)</h3>
              <p className="text-gray-600 text-sm mb-3">
                If you are in the European Economic Area, the United Kingdom or Switzerland, you have
                additional rights under data protection law:
              </p>
              <div className="mb-3">
                <h4 className="font-medium text-foreground text-sm mb-1">Lawful basis for processing</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• <strong>Consent:</strong> for optional features such as location check-ins</li>
                  <li>• <strong>Contract:</strong> to provide the co-parenting service you signed up for</li>
                  <li>• <strong>Legitimate interest:</strong> to keep the service secure and prevent fraud</li>
                </ul>
              </div>
              <div className="mb-3">
                <h4 className="font-medium text-foreground text-sm mb-1">Additional rights</h4>
                <ul className="text-sm text-gray-600 space-y-1">
                  <li>• Right to erasure</li>
                  <li>• Right to data portability in a machine-readable format</li>
                  <li>• Right to restrict or object to certain processing</li>
                  <li>• Right to complain to your local supervisory authority</li>
                </ul>
              </div>
              <div>
                <h4 className="font-medium text-foreground text-sm mb-1">Transfers and processors</h4>
                <p className="text-sm text-gray-600">
                  Your data is processed in the United States. Where the law requires it, we use
                  Standard Contractual Clauses for transfers, and data processing agreements with
                  our service providers. To ask about either, email <MailLink />.
                </p>
              </div>
            </div>

            <Card title="Changes to this policy">
              <p>
                We will tell you about significant changes by email or in the app before they take
                effect. Changes to how we handle children&apos;s information need new parental
                consent first.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Contact */}
      <section className="py-16 sm:py-20 bg-gradient-to-br from-cg-sage to-cg-slate text-white">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <h2 className="text-3xl sm:text-4xl font-serif mb-4" style={{ fontFamily: 'var(--font-serif)' }}>
            Questions about privacy?
          </h2>
          <p className="text-white/80 mb-2 max-w-xl mx-auto">Email us and a person will reply.</p>
          <p className="text-white/60 text-sm mb-8">
            {OPERATOR_NAME} &middot; {OPERATOR_ADDRESS}
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <a
              href={`mailto:${PRIVACY_EMAIL}`}
              className="inline-flex items-center justify-center px-8 py-4 bg-cg-amber text-white font-semibold rounded-full hover:bg-[#c26647] transition-all"
            >
              {PRIVACY_EMAIL}
            </a>
            <Link
              href="/legal/terms"
              className="inline-flex items-center justify-center px-8 py-4 bg-white/10 text-white font-semibold rounded-full hover:bg-white/20 transition-all border-2 border-white/30"
            >
              Terms of Service
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
