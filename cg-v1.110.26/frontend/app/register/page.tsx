'use client';

import { useState, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { APIError, getAccessToken } from '@/lib/api';
import { signInWithGoogle } from '@/lib/supabase';
import { Loader2, Mail, Lock, User, ArrowRight, Users, CheckCircle, AlertCircle } from 'lucide-react';
import { trackSignupStarted, trackSignupCompleted, trackBeginCheckout } from '@/lib/analytics';

/* =============================================================================
   REGISTER PAGE
   Design: Organic Minimalist ("The Sanctuary of Truth")
   Palette: sage, slate and sand tokens from DESIGN.md
   ============================================================================= */

interface InviteData {
  case_id: string;
  role: string;
  name: string;
  email: string;
  token: string;
}

interface GrantData {
  code: string;
  partner: string;
}

/** Decode the base64 JSON `invite` query parameter, if present and valid. */
function parseInvite(invite: string | null): InviteData | null {
  if (!invite) return null;
  try {
    return JSON.parse(atob(invite)) as InviteData;
  } catch (e) {
    console.error('Failed to parse invite data:', e);
    return null;
  }
}

/** Turn a failed sign-up into "what happened → what to do" copy. */
/** Key the Google sign-up flow uses to carry the age gate through the OAuth
 *  redirect to /auth/sync, which reads and removes it. */
const SIGNUP_AGE_KEY = 'cg_signup_age';

function yearsSince(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age;
}

/** Client-side copy of the server's age gate, for a quick message. The
 *  server makes the decision. */
function ageProblem(isAdult: boolean, dateOfBirth: string): string | null {
  if (!dateOfBirth) return 'Enter your date of birth.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return 'Check your date of birth.';
  const age = yearsSince(dateOfBirth);
  if (age < 0 || age > 120) return 'Check your date of birth.';
  if (age < 18) return 'You must be 18 or older to create a CommonGround account.';
  if (!isAdult) return 'Tick the box to confirm you are 18 or older.';
  return null;
}

function registerErrorMessage(err: unknown): string {
  if (err instanceof APIError) {
    if (err.status === 409 || /already registered/i.test(err.message)) {
      return 'An account with this email already exists. Sign in instead, or reset your password.';
    }
    if (err.status === 400 || err.status === 422) {
      return "Some of your details weren't accepted. Check your name, email and password, then try again.";
    }
    if (err.status === 429) {
      return 'Too many sign-up attempts. Wait a few minutes, then try again.';
    }
  }
  return "We couldn't create your account. Check your connection and try again.";
}

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register } = useAuth();
  const [step, setStep] = useState(1);
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [billingInterval, setBillingInterval] = useState<'month' | 'year'>('month');

  // Invite and grant code come from the URL, so derive them instead of copying into state.
  const inviteParam = searchParams.get('invite');
  const inviteData = useMemo(() => parseInvite(inviteParam), [inviteParam]);
  const grantCode = searchParams.get('grant_code');
  const partner = searchParams.get('partner');
  const grantData = useMemo<GrantData | null>(
    () => (grantCode ? { code: grantCode.toUpperCase(), partner: partner || '' } : null),
    [grantCode, partner]
  );

  // Pre-fill the form from the invite on first render.
  const [formData, setFormData] = useState(() => {
    const nameParts = inviteData?.name?.split(' ') || [];
    return {
      email: inviteData?.email || '',
      password: '',
      confirmPassword: '',
      first_name: nameParts[0] || '',
      last_name: nameParts.slice(1).join(' ') || '',
    };
  });
  const [error, setError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [ageError, setAgeError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<boolean>(false);

  const handleGoogleSignIn = async () => {
    setError('');
    const problem = ageProblem(isAdult, dateOfBirth);
    setAgeError(problem ?? '');
    if (problem) return;
    try {
      sessionStorage.setItem(
        SIGNUP_AGE_KEY,
        JSON.stringify({ age_attested: true, date_of_birth: dateOfBirth })
      );
    } catch {
      // Storage blocked: the server refuses a new account without the age gate.
    }
    setOauthLoading(true);
    try {
      trackSignupStarted('google');
      await signInWithGoogle();
      // Redirect happens automatically via Supabase OAuth
    } catch (err) {
      console.error('Google sign-up failed:', err);
      setError("We couldn't start Google sign-up. Try again, or sign up with your email.");
      setOauthLoading(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const plans = [
    {
      id: 'web_starter',
      name: 'Web Starter',
      price: { month: 0, year: 0 },
      features: ['Basic messaging', 'Case management', 'Standard reports'],
      priceId: { month: 'price_1TE0bXBJIivbOFX7luV9H7OZ', year: 'price_1TE0bXBJIivbOFX7luV9H7OZ' }
    },
    {
      id: 'plus',
      name: 'Plus',
      price: { month: 17.99, year: 199.99 },
      features: ['Priority support', 'Advanced analytics', 'Unlimited storage'],
      priceId: { month: 'price_1TE0bXBJIivbOFX70Ysv656Q', year: 'price_1TE0bYBJIivbOFX7atup1qAE' }
    },
    {
      id: 'complete',
      name: 'Complete',
      price: { month: 34.99, year: 349.99 },
      features: ['Everything in Plus', 'Legal assistance', 'Expert consultation'],
      priceId: { month: 'price_1TE0bYBJIivbOFX7VqmtQH23', year: 'price_1TE0bZBJIivbOFX77f2QUPc6' }
    }
  ];

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setPasswordError('');
    setConfirmError('');

    // Validation for Step 1 — errors sit under the field they belong to
    if (formData.password.length < 8) {
      setPasswordError('Use at least 8 characters for your password.');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setConfirmError("These passwords don't match. Type the same password in both fields.");
      return;
    }

    const problem = ageProblem(isAdult, dateOfBirth);
    setAgeError(problem ?? '');
    if (problem) return;

    trackSignupStarted('email');
    setStep(2);
  };

  const handleSubmit = async () => {
    if (!selectedPlan) {
      setError('Choose a plan to continue.');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const plan = plans.find(p => p.id === selectedPlan);
      const response = await register({
        email: formData.email,
        password: formData.password,
        first_name: formData.first_name,
        last_name: formData.last_name,
        age_attested: isAdult,
        date_of_birth: dateOfBirth,
        subscription_price_id: billingInterval === 'month' ? plan?.priceId.month : plan?.priceId.year
      });

      // Track signup completion
      trackSignupCompleted('email');
      if (plan && plan.price[billingInterval] > 0) {
        trackBeginCheckout(plan.name, plan.price[billingInterval]);
      }

      // If a checkout URL is returned, redirect to Stripe
      if (response && response.checkout_url) {
        window.location.assign(response.checkout_url);
        return; // Don't proceed to dashboard yet
      }

      // If we have invite data, accept the invite to link user to case
      if (inviteData) {
        try {
          const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
          const token = getAccessToken();

          const response = await fetch(`${API_BASE}/cases/accept-invite`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              case_id: inviteData.case_id,
              role: inviteData.role,
              token: inviteData.token,
            }),
          });

          if (!response.ok) {
            console.error('Failed to accept invite:', await response.text());
          }
        } catch (inviteErr) {
          console.error('Error accepting invite:', inviteErr);
        }
      }

      // If we have grant code data, redeem the code
      if (grantData) {
        try {
          const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
          const token = getAccessToken();

          const response = await fetch(`${API_BASE}/api/v1/grants/redeem`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              code: grantData.code,
            }),
          });

          if (!response.ok) {
            console.error('Failed to redeem grant code');
          }
        } catch (grantErr) {
          console.error('Error redeeming grant code:', grantErr);
        }
      }

      // Honor an explicit internal redirect (e.g. professional signup CTAs
      // pass ?redirect=/professional/onboarding). Internal paths only.
      const explicitRedirect = searchParams.get('redirect');
      const safeRedirect =
        explicitRedirect && explicitRedirect.startsWith('/') && !explicitRedirect.startsWith('//')
          ? explicitRedirect
          : null;
      router.push(safeRedirect || '/dashboard');
    } catch (err) {
      setError(registerErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-cg-sand">
      {/* On-brand botanical background, kept faint so text stays readable */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
        <div
          className="absolute inset-0 bg-cover bg-center opacity-[0.08] sm:opacity-[0.12]"
          style={{ backgroundImage: "url('/images/auth-bg.png')" }}
        />
      </div>

      {/* Header */}
      <header className="relative z-10 p-6 flex justify-center sm:justify-start">
        <Link href="/" className="inline-flex items-center gap-2 text-foreground hover:text-cg-sage transition-colors">
          <svg className="w-[52px] h-[52px] sm:w-[40px] sm:h-[40px]" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <defs>
              <linearGradient id="reg-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--cg-slate-subtle)" />
                <stop offset="100%" stopColor="var(--border)" />
              </linearGradient>
              <linearGradient id="reg-lf" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--cg-sage-light)" />
                <stop offset="100%" stopColor="var(--cg-sage)" />
              </linearGradient>
              <linearGradient id="reg-rf" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--cg-slate-light)" />
                <stop offset="100%" stopColor="var(--cg-slate)" />
              </linearGradient>
            </defs>
            <rect width="512" height="512" rx="120" fill="url(#reg-bg)" />
            <circle cx="168" cy="148" r="48" fill="url(#reg-lf)" />
            <path d="M118 218 Q168 258 218 218" stroke="url(#reg-lf)" strokeWidth="16" strokeLinecap="round" fill="none" />
            <circle cx="344" cy="148" r="48" fill="url(#reg-rf)" />
            <path d="M294 218 Q344 258 394 218" stroke="url(#reg-rf)" strokeWidth="16" strokeLinecap="round" fill="none" />
            <path d="M218 168 Q256 104 294 168" stroke="var(--cg-amber)" strokeWidth="10" strokeLinecap="round" fill="none" opacity="0.95" />
            <circle cx="256" cy="330" r="38" fill="var(--cg-amber)" />
            <path d="M218 382 Q256 414 294 382" stroke="var(--cg-amber)" strokeWidth="12" strokeLinecap="round" fill="none" />
          </svg>
          <span style={{ fontFamily: 'var(--font-serif)' }} className="text-xl">
            <span className="font-bold text-foreground">Common</span><span className="font-normal text-cg-sage">Ground</span>
          </span>
        </Link>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8">
        <div className={`w-full ${step === 1 ? 'max-w-md' : 'max-w-4xl transition-all duration-500'}`}>
          {/* Invitation Banner */}
          {inviteData && (
            <div className="mb-6 p-4 bg-cg-sage-subtle border border-cg-sage/20 rounded-2xl flex items-start gap-3">
              <Users className="h-5 w-5 text-cg-sage flex-shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="font-medium text-foreground">You&apos;ve been invited</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Join this case as <span className="font-medium text-foreground">{inviteData.role}</span>
                </p>
              </div>
            </div>
          )}

          {/* Step Indicator */}
          <div className="flex justify-center mb-8 gap-2" role="img" aria-label={`Step ${step} of 2`}>
            <div className={`h-1.5 w-12 rounded-full transition-all ${step >= 1 ? 'bg-cg-sage' : 'bg-border'}`} />
            <div className={`h-1.5 w-12 rounded-full transition-all ${step >= 2 ? 'bg-cg-sage' : 'bg-border'}`} />
          </div>

          {/* Registration Card */}
          <div className="bg-card rounded-2xl border border-border p-8 sm:p-10">
            {step === 1 ? (
              <>
                {/* Header */}
                <div className="text-center mb-8">
                  <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground mb-2">
                    Create your account
                  </h1>
                  <p className="text-muted-foreground">
                    {inviteData ? 'Finish signing up to join your case.' : 'Set up the schedule, messages and expenses for your family.'}
                  </p>
                </div>

                {/* Error Message */}
                {error && (
                  <div role="alert" className="mb-6 p-4 bg-cg-error-subtle border border-cg-error/30 rounded-xl flex items-start gap-3">
                    <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="text-sm text-cg-error-dark font-medium">
                      {error}
                      {error.startsWith('An account with this email') && (
                        <>
                          {' '}
                          <Link href="/login" className="underline">Sign in</Link>
                          {' · '}
                          <Link href="/forgot-password" className="underline">Reset password</Link>
                        </>
                      )}
                    </p>
                  </div>
                )}

                {/* Registration Form */}
                <form onSubmit={handleNextStep} className="space-y-5">
                  {/* Name Fields */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label htmlFor="first_name" className="block text-sm font-medium text-foreground">
                        First name
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                          <User className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                        </div>
                        <input
                          autoComplete="given-name"
                          id="first_name"
                          name="first_name"
                          type="text"
                          value={formData.first_name}
                          onChange={handleChange}
                          placeholder="John"
                          required
                          className="w-full min-h-[44px] pl-12 pr-4 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-colors"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label htmlFor="last_name" className="block text-sm font-medium text-foreground">
                        Last name
                      </label>
                      <input
                        autoComplete="family-name"
                        id="last_name"
                        name="last_name"
                        type="text"
                        value={formData.last_name}
                        onChange={handleChange}
                        placeholder="Doe"
                        required
                        className="w-full min-h-[44px] px-4 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-colors"
                      />
                    </div>
                  </div>

                  {/* Email Field */}
                  <div className="space-y-2">
                    <label htmlFor="email" className="block text-sm font-medium text-foreground">
                      Email
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                        <Mail className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      </div>
                      <input autoComplete="email"
                        id="email"
                        name="email"
                        type="email"
                        value={formData.email}
                        onChange={handleChange}
                        placeholder="you@email.com"
                        required
                        disabled={!!inviteData?.email}
                        className="w-full min-h-[44px] pl-12 pr-4 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-colors disabled:opacity-50 disabled:bg-muted"
                      />
                    </div>
                    {inviteData?.email && (
                      <p className="text-sm text-muted-foreground flex items-center gap-1">
                        <CheckCircle className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Filled in from your invitation
                      </p>
                    )}
                  </div>

                  {/* Password Field */}
                  <div className="space-y-2">
                    <label htmlFor="password" className="block text-sm font-medium text-foreground">
                      Password
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                        <Lock className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      </div>
                      <input autoComplete="new-password"
                        id="password"
                        name="password"
                        type="password"
                        value={formData.password}
                        onChange={handleChange}
                        placeholder="••••••••"
                        required
                        aria-invalid={passwordError ? true : undefined}
                        aria-describedby={passwordError ? 'password-hint password-error' : 'password-hint'}
                        className="w-full min-h-[44px] pl-12 pr-4 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-colors"
                      />
                    </div>
                    <p id="password-hint" className="text-sm text-muted-foreground">At least 8 characters</p>
                    {passwordError && (
                      <p id="password-error" role="alert" className="text-sm text-cg-error-dark flex items-start gap-1.5">
                        <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
                        {passwordError}
                      </p>
                    )}
                  </div>

                  {/* Confirm Password Field */}
                  <div className="space-y-2">
                    <label htmlFor="confirmPassword" className="block text-sm font-medium text-foreground">
                      Confirm password
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                        <Lock className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      </div>
                      <input autoComplete="new-password"
                        id="confirmPassword"
                        name="confirmPassword"
                        type="password"
                        value={formData.confirmPassword}
                        onChange={handleChange}
                        placeholder="••••••••"
                        required
                        aria-invalid={confirmError ? true : undefined}
                        aria-describedby={confirmError ? 'confirm-error' : undefined}
                        className="w-full min-h-[44px] pl-12 pr-4 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-colors"
                      />
                    </div>
                    {confirmError && (
                      <p id="confirm-error" role="alert" className="text-sm text-cg-error-dark flex items-start gap-1.5">
                        <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
                        {confirmError}
                      </p>
                    )}
                  </div>

                  {/* Age gate: CommonGround accounts are for adults. Date of
                      birth is checked at sign-up and not stored. */}
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <label htmlFor="date_of_birth" className="block text-sm font-medium text-foreground">
                        Date of birth
                      </label>
                      <input
                        id="date_of_birth"
                        name="date_of_birth"
                        type="date"
                        autoComplete="bday"
                        value={dateOfBirth}
                        onChange={(e) => setDateOfBirth(e.target.value)}
                        required
                        aria-invalid={ageError ? true : undefined}
                        aria-describedby={ageError ? 'dob-hint age-error' : 'dob-hint'}
                        className="w-full min-h-[44px] px-4 py-3 rounded-xl border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-transparent transition-colors"
                      />
                      <p id="dob-hint" className="text-sm text-muted-foreground">
                        We use this to check you are 18 or older. We don&apos;t keep it.
                      </p>
                    </div>
                    <div className="flex items-start gap-3">
                      <input
                        id="age_attested"
                        type="checkbox"
                        checked={isAdult}
                        onChange={(e) => setIsAdult(e.target.checked)}
                        required
                        aria-invalid={ageError ? true : undefined}
                        aria-describedby={ageError ? 'age-error' : undefined}
                        className="mt-0.5 h-5 w-5 shrink-0 rounded border-border accent-cg-sage"
                      />
                      <label htmlFor="age_attested" className="text-sm font-medium text-foreground">
                        I am 18 or older
                      </label>
                    </div>
                    {ageError && (
                      <p id="age-error" role="alert" className="text-sm text-cg-error-dark flex items-start gap-1.5">
                        <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
                        {ageError}
                      </p>
                    )}
                  </div>

                  {/* Terms Agreement */}
                  <p className="text-sm text-muted-foreground text-center">
                    By creating an account, you agree to our{' '}
                    <Link href="/legal/terms" className="text-cg-sage-deep underline underline-offset-2">
                      Terms of Service
                    </Link>{' '}
                    and{' '}
                    <Link href="/legal/privacy" className="text-cg-sage-deep underline underline-offset-2">
                      Privacy Policy
                    </Link>
                    , including that legal professionals you authorize on a case
                    may view your communications for that case.
                  </p>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    className="w-full min-h-[44px] py-3.5 px-6 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white font-medium transition-colors flex items-center justify-center gap-2"
                  >
                    <span>Continue to plans</span>
                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
                  </button>
                </form>

                {/* OAuth Divider */}
                <div className="relative my-6">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-border" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="bg-card px-4 text-sm text-muted-foreground">
                      or sign up with
                    </span>
                  </div>
                </div>

                {/* OAuth Buttons */}
                <div className="flex flex-col gap-3">
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={oauthLoading}
                    className="flex items-center justify-center gap-2 min-h-[44px] py-3 px-4 rounded-xl border border-border bg-background hover:bg-muted transition-colors disabled:opacity-50"
                  >
                    {oauthLoading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
                    ) : (
                      // Google's logo colours are required by its brand rules, so they stay as hex.
                      <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                      </svg>
                    )}
                    <span className="text-sm font-medium text-foreground">Sign up with Google</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Step 2: Subscription Selection */}
                <div className="text-center mb-8">
                  <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground mb-2">
                    Choose your plan
                  </h1>
                  <p className="text-muted-foreground">
                    Pick the plan that fits your family.
                  </p>
                </div>

                {/* Billing Toggle */}
                <div className="flex justify-center items-center gap-4 mb-10">
                  <span className={`text-sm font-medium ${billingInterval === 'month' ? 'text-foreground' : 'text-muted-foreground'}`}>Monthly</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={billingInterval === 'year'}
                    aria-label="Bill yearly (save 15%)"
                    onClick={() => setBillingInterval(prev => prev === 'month' ? 'year' : 'month')}
                    className="relative w-12 h-6 rounded-full bg-cg-sage/20 transition-colors before:absolute before:-inset-2.5 before:content-[''] focus:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-cg-sage transition-transform ${billingInterval === 'year' ? 'translate-x-6' : ''}`} />
                  </button>
                  <span className={`text-sm font-medium ${billingInterval === 'year' ? 'text-foreground' : 'text-muted-foreground'}`}>
                    Yearly <span className="text-cg-sage-dark text-xs bg-cg-sage-subtle px-1.5 py-0.5 rounded-full ml-1">Save 15%</span>
                  </span>
                </div>

                {/* Error Message */}
                {error && (
                  <div role="alert" className="mb-6 p-4 bg-cg-error-subtle border border-cg-error/30 rounded-xl flex items-start gap-3">
                    <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="text-sm text-cg-error-dark font-medium">
                      {error}
                      {error.startsWith('An account with this email') && (
                        <>
                          {' '}
                          <Link href="/login" className="underline">Sign in</Link>
                          {' · '}
                          <Link href="/forgot-password" className="underline">Reset password</Link>
                        </>
                      )}
                    </p>
                  </div>
                )}

                {/* Plans Grid — native radio group so it works with keyboard and screen readers */}
                <fieldset className="mb-10">
                  <legend className="sr-only">Subscription plan</legend>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {plans.map((plan) => {
                      const isSelected = selectedPlan === plan.id;
                      const nameId = `plan-${plan.id}-name`;
                      const priceId = `plan-${plan.id}-price`;
                      const featuresId = `plan-${plan.id}-features`;
                      return (
                        <label
                          key={plan.id}
                          className={`relative block cursor-pointer group rounded-2xl border-2 p-6 transition-colors duration-200 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cg-sage has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background ${isSelected
                            ? 'border-cg-sage bg-cg-sage-subtle ring-1 ring-cg-sage'
                            : 'border-border bg-background hover:border-cg-sage/50'
                            }`}
                        >
                          <input
                            type="radio"
                            name="subscription-plan"
                            value={plan.id}
                            checked={isSelected}
                            onChange={() => setSelectedPlan(plan.id)}
                            aria-labelledby={`${nameId} ${priceId}`}
                            aria-describedby={featuresId}
                            className="sr-only"
                          />
                          {isSelected && (
                            <div aria-hidden="true" className="absolute top-4 right-4 h-6 w-6 rounded-full bg-cg-sage flex items-center justify-center">
                              <CheckCircle className="h-4 w-4 text-white" />
                            </div>
                          )}

                          <span id={nameId} className="block font-serif text-xl font-bold mb-2 group-hover:text-cg-sage transition-colors">{plan.name}</span>
                          <span id={priceId} className="block mb-4">
                            <span className="text-3xl font-bold">${billingInterval === 'month' ? plan.price.month : plan.price.year}</span>
                            <span aria-hidden="true" className="text-muted-foreground text-sm ml-1">/{billingInterval === 'month' ? 'mo' : 'yr'}</span>
                            <span className="sr-only">{billingInterval === 'month' ? ' per month' : ' per year'}</span>
                          </span>

                          <ul id={featuresId} className="space-y-3 mb-6">
                            {plan.features.map((feature, i) => (
                              <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                                <CheckCircle aria-hidden="true" className="h-4 w-4 text-cg-sage flex-shrink-0 mt-0.5" />
                                <span>{feature}</span>
                              </li>
                            ))}
                          </ul>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                {/* Actions */}
                <div className="flex flex-col sm:flex-row gap-4">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="flex-1 min-h-[44px] py-3.5 px-6 rounded-xl border border-border text-foreground hover:bg-muted font-medium transition-colors text-center"
                  >
                    Back to your details
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={isLoading || !selectedPlan}
                    className="flex-[2] min-h-[44px] py-3.5 px-6 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                        <span>Creating your account…</span>
                      </>
                    ) : (
                      <>
                        <span>Create account</span>
                        <ArrowRight className="h-5 w-5" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>
              </>
            )}

            {/* Divider */}
            {step === 1 && (
              <>
                <div className="relative my-8">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-border" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="bg-card px-4 text-sm text-muted-foreground">Already have an account?</span>
                  </div>
                </div>

                <Link
                  href="/login"
                  className="block w-full min-h-[44px] py-3.5 px-6 rounded-xl border-2 border-cg-sage text-cg-sage hover:bg-cg-sage-subtle font-medium transition-colors text-center"
                >
                  Sign in
                </Link>
              </>
            )}
          </div>

          {/* Features */}
          <div className="mt-8 grid grid-cols-3 gap-4 text-center">
            <div className="p-4 rounded-2xl bg-card border border-border">
              <div className="w-10 h-10 mx-auto mb-2 rounded-xl bg-cg-sage-subtle flex items-center justify-center">
                <svg className="h-5 w-5 text-cg-sage" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
              </div>
              <p className="text-sm font-medium text-foreground">ARIA messaging</p>
            </div>

            <div className="p-4 rounded-2xl bg-card border border-border">
              <div className="w-10 h-10 mx-auto mb-2 rounded-xl bg-cg-sage-subtle flex items-center justify-center">
                <svg className="h-5 w-5 text-cg-sage" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                  />
                </svg>
              </div>
              <p className="text-sm font-medium text-foreground">Schedule</p>
            </div>

            <div className="p-4 rounded-2xl bg-card border border-border">
              <div className="w-10 h-10 mx-auto mb-2 rounded-xl bg-cg-sage-subtle flex items-center justify-center">
                <svg className="h-5 w-5 text-cg-sage" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                  />
                </svg>
              </div>
              <p className="text-sm font-medium text-foreground">Court-ready</p>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 py-6 text-center">
        <div className="flex items-center justify-center gap-6 text-sm text-muted-foreground">
          <Link href="/legal/privacy" className="hover:text-cg-sage transition-colors">
            Privacy
          </Link>
          <Link href="/legal/terms" className="hover:text-cg-sage transition-colors">
            Terms
          </Link>
          <Link href="/help" className="hover:text-cg-sage transition-colors">
            Help
          </Link>
        </div>
      </footer>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-cg-sand">
          <div className="text-center">
            <Loader2 className="h-10 w-10 animate-spin text-cg-sage mx-auto" aria-hidden="true" />
            <p className="mt-4 text-muted-foreground" role="status">Loading sign-up…</p>
          </div>
        </div>
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
