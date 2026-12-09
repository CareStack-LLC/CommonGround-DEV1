'use client';

/**
 * KidSpace sign-in.
 *
 * A parent sets up the child's tablet once with an 8-character code
 * (Parent app → My Circle → "Set up device"). The device remembers each
 * paired child, so sign-in is: tap your picture, enter your PIN.
 *
 * Families that haven't paired a device yet can still use a family link
 * (?family=…) and type their username.
 */

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { myCircleAPI } from '@/lib/api';
import { ConsentRequiredScreen } from '@/components/consent/consent-required-screen';
import { CONSENT_REQUIRED_CODE, isConsentRequiredError } from '@/components/consent/consent-api';
import { bodyHasCode } from '@/lib/error-code';
import { markSignedIn } from '@/lib/participant-session';

const API = process.env.NEXT_PUBLIC_API_URL || '';
const DEVICE_KEY = 'kidspace_device_profiles';
const MIN_PIN = 4;
const MAX_PIN = 6;

const AVATAR_EMOJI: Record<string, string> = {
  lion: '🦁', panda: '🐼', unicorn: '🦄', bear: '🐻', cat: '🐱', dog: '🐶',
  rabbit: '🐰', fox: '🦊', koala: '🐨', penguin: '🐧', monkey: '🐵', dragon: '🐉',
};

interface Profile {
  family_file_id: string;
  username: string;
  child_name: string;
  avatar_id?: string | null;
}

/** What the code lookup shows before pairing: no name, no family id. */
interface PairingPreview {
  confirmation_token: string;
  initial: string;
  avatar_id?: string | null;
}

function loadProfiles(): Profile[] {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    return raw ? (JSON.parse(raw) as Profile[]) : [];
  } catch {
    return [];
  }
}

function saveProfiles(profiles: Profile[]) {
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify(profiles));
  } catch {
    // storage unavailable: pairing lasts for this visit only
  }
}

function ChildSignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const familyFromLink = params.get('family');
  const codeFromLink = params.get('code');

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [step, setStep] = useState<'pick' | 'pair' | 'confirm' | 'pin' | 'name'>('pick');
  const [preview, setPreview] = useState<PairingPreview | null>(null);
  const [selected, setSelected] = useState<Profile | null>(null);
  const [code, setCode] = useState(codeFromLink || '');
  const [typedName, setTypedName] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A parent hasn't given (or has withdrawn) permission: nothing the child
  // can fix, so show the calm "ask a grown-up" screen instead of an error.
  const [needsConsent, setNeedsConsent] = useState(false);
  const pinInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = loadProfiles();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists after hydration
    setProfiles(saved);
    if (codeFromLink) setStep('pair');
    else if (saved.length === 0) setStep(familyFromLink ? 'name' : 'pair');
  }, [codeFromLink, familyFromLink]);

  useEffect(() => {
    if (step === 'pin') pinInput.current?.focus();
  }, [step]);

  async function pairDevice(e?: React.FormEvent) {
    e?.preventDefault();
    const clean = code.trim().toUpperCase();
    if (clean.length !== 8) {
      setError('The code has 8 letters and numbers.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/v1/my-circle/device-setup/${encodeURIComponent(clean)}`);
      if (!res.ok) {
        if (res.status === 403 && bodyHasCode(await res.json().catch(() => null), CONSENT_REQUIRED_CODE)) {
          setNeedsConsent(true);
          return;
        }
        setError(res.status === 429 ? 'Too many tries. Wait a few minutes, then ask a grown-up.' : "That code didn't work. Ask a grown-up for a new one.");
        return;
      }
      setPreview((await res.json()) as PairingPreview);
      setStep('confirm');
    } catch {
      setError("We couldn't reach CommonGround. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  // Redeeming uses up the code, so this only runs once the child says
  // "that's me".
  async function confirmPairing() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/v1/my-circle/device-setup/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation_token: preview.confirmation_token }),
      });
      if (!res.ok) {
        if (res.status === 403 && bodyHasCode(await res.json().catch(() => null), CONSENT_REQUIRED_CODE)) {
          setNeedsConsent(true);
          return;
        }
        setPreview(null);
        setStep('pair');
        setError("That code doesn't work any more. Ask a grown-up for a new one.");
        return;
      }
      const info = (await res.json()) as Profile;
      const next = [...profiles.filter((p) => p.username !== info.username || p.family_file_id !== info.family_file_id), info];
      saveProfiles(next);
      setProfiles(next);
      setCode('');
      setPreview(null);
      setSelected(info);
      setStep('pin');
    } catch {
      setError("We couldn't reach CommonGround. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signIn(e?: React.FormEvent) {
    e?.preventDefault();
    const who = selected ?? (familyFromLink && typedName ? { family_file_id: familyFromLink, username: typedName.trim(), child_name: typedName.trim() } : null);
    if (!who) return;
    if (pin.length < MIN_PIN) {
      setError(`Your PIN has ${MIN_PIN} to ${MAX_PIN} numbers.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await myCircleAPI.childUserLogin(who.family_file_id, who.username, pin);
      // The session token is an HttpOnly cookie the server just set; keep
      // only when it expires.
      markSignedIn('child', response.expires_in);
      localStorage.setItem('child_user', JSON.stringify({
        userId: response.user_id,
        childId: response.child_id,
        childName: response.child_name,
        avatarId: response.avatar_id,
        familyFileId: response.family_file_id,
      }));
      if (response.contacts?.length) {
        localStorage.setItem('child_contacts', JSON.stringify(response.contacts));
      }
      router.push('/my-circle/child/dashboard');
    } catch (err: unknown) {
      if (isConsentRequiredError(err)) {
        setNeedsConsent(true);
        return;
      }
      const msg = err instanceof Error ? err.message : '';
      setError(/too many/i.test(msg) ? msg : "That PIN didn't match. Try again.");
      setPin('');
      pinInput.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  function pressDigit(d: string) {
    setError(null);
    setPin((p) => (p.length < MAX_PIN ? p + d : p));
    pinInput.current?.focus();
  }

  if (needsConsent) return <ConsentRequiredScreen />;

  const shell = (children: React.ReactNode) => (
    <main id="main-content" className="min-h-screen bg-kid-cream px-4 py-10 text-kid-ink">
      <div className="mx-auto w-full max-w-md">
        <p className="text-center text-lg font-bold text-kid-go">KidSpace</p>
        {children}
        <p className="mt-10 text-center text-base text-kid-muted">Need help? Ask a grown-up.</p>
      </div>
    </main>
  );

  if (step === 'pair') {
    return shell(
      <form onSubmit={pairDevice} className="mt-6 rounded-kid bg-kid-card border border-kid-line p-6">
        <h1 className="text-2xl font-bold">Set up this device</h1>
        <p className="mt-2 text-base text-kid-muted">
          A grown-up can find the code in the CommonGround app, under My Circle.
        </p>
        <label htmlFor="pair-code" className="mt-5 block text-base font-semibold">Setup code</label>
        <input
          id="pair-code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          className="mt-2 w-full rounded-kid border-2 border-kid-line bg-kid-card px-4 py-4 text-center text-2xl font-bold tracking-[0.3em] focus:border-kid-go focus:outline-none focus:ring-2 focus:ring-kid-go"
          aria-describedby={error ? 'pair-error' : undefined}
          aria-invalid={!!error}
        />
        {error && <p id="pair-error" role="alert" className="mt-3 text-base font-medium text-kid-warm">{error}</p>}
        <button type="submit" disabled={busy || code.length !== 8}
                className="kid-target mt-5 flex w-full items-center justify-center gap-2 rounded-kid bg-kid-go px-4 py-4 text-xl font-bold text-white hover:bg-kid-go-hover disabled:opacity-50">
          {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />} Set up
        </button>
        {profiles.length > 0 && (
          <button type="button" onClick={() => { setError(null); setStep('pick'); }}
                  className="mt-3 w-full rounded-kid px-4 py-3 text-base font-semibold text-kid-go underline">
            Back to sign in
          </button>
        )}
      </form>
    );
  }

  if (step === 'confirm' && preview) {
    return shell(
      <section className="mt-6 rounded-kid bg-kid-card border border-kid-line p-6 text-center" aria-labelledby="confirm-title">
        <span aria-hidden="true" className="text-6xl">
          {preview.avatar_id && AVATAR_EMOJI[preview.avatar_id] ? AVATAR_EMOJI[preview.avatar_id] : preview.initial}
        </span>
        <h1 id="confirm-title" className="mt-3 text-2xl font-bold">Is this you?</h1>
        <p className="mt-1 text-base text-kid-muted">Your name starts with {preview.initial}.</p>
        {error && <p role="alert" className="mt-3 text-base font-medium text-kid-warm">{error}</p>}
        <button type="button" onClick={confirmPairing} disabled={busy}
                className="kid-target mt-5 flex w-full items-center justify-center gap-2 rounded-kid bg-kid-go px-4 py-4 text-xl font-bold text-white hover:bg-kid-go-hover disabled:opacity-50">
          {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />} Yes, that&apos;s me
        </button>
        <button type="button" onClick={() => { setPreview(null); setError(null); setStep('pair'); }}
                className="mt-3 w-full px-4 py-3 text-base font-semibold text-kid-go underline">
          No, go back
        </button>
      </section>
    );
  }

  if (step === 'name') {
    return shell(
      <form onSubmit={(e) => { e.preventDefault(); if (typedName.trim()) setStep('pin'); }} className="mt-6 rounded-kid bg-kid-card border border-kid-line p-6">
        <h1 className="text-2xl font-bold">Hi! What&apos;s your username?</h1>
        <label htmlFor="kid-username" className="mt-5 block text-base font-semibold">Username</label>
        <input id="kid-username" value={typedName} onChange={(e) => setTypedName(e.target.value)}
               autoComplete="username" autoCapitalize="none"
               className="mt-2 w-full rounded-kid border-2 border-kid-line bg-kid-card px-4 py-4 text-xl focus:border-kid-go focus:outline-none focus:ring-2 focus:ring-kid-go" />
        <button type="submit" disabled={!typedName.trim()}
                className="kid-target mt-5 w-full rounded-kid bg-kid-go px-4 py-4 text-xl font-bold text-white hover:bg-kid-go-hover disabled:opacity-50">
          Next
        </button>
        <button type="button" onClick={() => setStep('pair')} className="mt-3 w-full px-4 py-3 text-base font-semibold text-kid-go underline">
          I have a setup code
        </button>
      </form>
    );
  }

  if (step === 'pin') {
    const who = selected?.child_name || typedName;
    return shell(
      <form onSubmit={signIn} className="mt-6 rounded-kid bg-kid-card border border-kid-line p-6">
        <div className="text-center">
          {selected?.avatar_id && (
            <span aria-hidden="true" className="text-6xl">{AVATAR_EMOJI[selected.avatar_id] ?? '🙂'}</span>
          )}
          <h1 className="mt-2 text-2xl font-bold">Hi {who}!</h1>
          <p className="mt-1 text-base text-kid-muted">Enter your secret PIN</p>
        </div>
        <label htmlFor="kid-pin" className="sr-only">PIN, {MIN_PIN} to {MAX_PIN} numbers</label>
        <input
          ref={pinInput}
          id="kid-pin"
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="current-password"
          value={pin}
          onChange={(e) => { setError(null); setPin(e.target.value.replace(/\D/g, '').slice(0, MAX_PIN)); }}
          className="mt-5 w-full rounded-kid border-2 border-kid-line bg-kid-card px-4 py-4 text-center text-3xl tracking-[0.5em] focus:border-kid-go focus:outline-none focus:ring-2 focus:ring-kid-go"
          aria-describedby={error ? 'pin-error' : undefined}
          aria-invalid={!!error}
        />
        {error && <p id="pin-error" role="alert" className="mt-3 text-center text-base font-medium text-kid-warm">{error}</p>}
        <div className="mt-5 grid grid-cols-3 gap-3" role="group" aria-label="Number pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => pressDigit(d)}
                    className="kid-target rounded-kid bg-kid-go-wash py-4 text-3xl font-bold text-kid-ink">
              {d}
            </button>
          ))}
          <button type="button" onClick={() => setPin('')} className="kid-target rounded-kid border border-kid-line py-4 text-lg font-semibold text-kid-muted">
            Clear
          </button>
          <button type="button" onClick={() => pressDigit('0')} className="kid-target rounded-kid bg-kid-go-wash py-4 text-3xl font-bold text-kid-ink">
            0
          </button>
          <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} className="kid-target rounded-kid border border-kid-line py-4 text-lg font-semibold text-kid-muted">
            Delete
          </button>
        </div>
        <button type="submit" disabled={busy || pin.length < MIN_PIN}
                className="kid-target mt-5 flex w-full items-center justify-center gap-2 rounded-kid bg-kid-go px-4 py-4 text-xl font-bold text-white hover:bg-kid-go-hover disabled:opacity-50">
          {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />} Go
        </button>
        <button type="button" onClick={() => { setPin(''); setError(null); setSelected(null); setStep(profiles.length ? 'pick' : familyFromLink ? 'name' : 'pair'); }}
                className="mt-3 w-full px-4 py-3 text-base font-semibold text-kid-go underline">
          Not {who}?
        </button>
      </form>
    );
  }

  // pick
  return shell(
    <section className="mt-6" aria-labelledby="pick-title">
      <h1 id="pick-title" className="text-center text-3xl font-bold">Who&apos;s here?</h1>
      <ul className="mt-6 grid grid-cols-2 gap-4">
        {profiles.map((p) => (
          <li key={`${p.family_file_id}:${p.username}`}>
            <button type="button" onClick={() => { setSelected(p); setPin(''); setError(null); setStep('pin'); }}
                    className="flex w-full flex-col items-center gap-2 kid-target rounded-kid bg-kid-card border border-kid-line p-5 ring-kid-go hover:bg-kid-wash focus-visible:outline-none focus-visible:ring-4">
              <span aria-hidden="true" className="text-6xl">{AVATAR_EMOJI[p.avatar_id ?? ''] ?? '🙂'}</span>
              <span className="text-xl font-bold">{p.child_name}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setStep('pair')}
              className="kid-target mt-6 w-full rounded-kid border-2 border-dashed border-kid-line px-4 py-4 text-lg font-semibold text-kid-info">
        Add a child to this device
      </button>
    </section>
  );
}

export default function ChildLoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-kid-cream"><Loader2 className="h-10 w-10 animate-spin text-kid-go" aria-label="Loading" /></div>}>
      <ChildSignIn />
    </Suspense>
  );
}
