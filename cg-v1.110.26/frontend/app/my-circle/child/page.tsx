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
  const [step, setStep] = useState<'pick' | 'pair' | 'pin' | 'name'>('pick');
  const [selected, setSelected] = useState<Profile | null>(null);
  const [code, setCode] = useState(codeFromLink || '');
  const [typedName, setTypedName] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pinInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = loadProfiles();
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
        setError(res.status === 400 ? 'That code has expired. Ask a grown-up for a new one.' : "That code didn't work. Check it with a grown-up.");
        return;
      }
      const info = (await res.json()) as Profile;
      const next = [...profiles.filter((p) => p.username !== info.username || p.family_file_id !== info.family_file_id), info];
      saveProfiles(next);
      setProfiles(next);
      setCode('');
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
      localStorage.setItem('child_token', response.access_token);
      localStorage.setItem('child_token_expires_at', String(Date.now() + response.expires_in * 1000));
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

  const shell = (children: React.ReactNode) => (
    <main id="main-content" className="min-h-screen bg-[var(--portal-background,#F4F8F7)] px-4 py-10 text-cg-ink">
      <div className="mx-auto w-full max-w-md">
        <p className="text-center text-sm font-semibold uppercase tracking-wide text-cg-sage">KidSpace</p>
        {children}
        <p className="mt-10 text-center text-base text-cg-slate">Need help? Ask a grown-up.</p>
      </div>
    </main>
  );

  if (step === 'pair') {
    return shell(
      <form onSubmit={pairDevice} className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold">Set up this device</h1>
        <p className="mt-2 text-base text-cg-slate">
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
          className="mt-2 w-full rounded-xl border-2 border-cg-slate/40 px-4 py-4 text-center text-2xl font-bold tracking-[0.3em] focus:border-cg-sage focus:outline-none focus:ring-2 focus:ring-cg-sage"
          aria-describedby={error ? 'pair-error' : undefined}
          aria-invalid={!!error}
        />
        {error && <p id="pair-error" role="alert" className="mt-3 text-base font-medium text-cg-error">{error}</p>}
        <button type="submit" disabled={busy || code.length !== 8}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-cg-sage px-4 py-4 text-lg font-bold text-white disabled:opacity-50">
          {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />} Set up
        </button>
        {profiles.length > 0 && (
          <button type="button" onClick={() => { setError(null); setStep('pick'); }}
                  className="mt-3 w-full rounded-xl px-4 py-3 text-base font-semibold text-cg-sage underline">
            Back to sign in
          </button>
        )}
      </form>
    );
  }

  if (step === 'name') {
    return shell(
      <form onSubmit={(e) => { e.preventDefault(); if (typedName.trim()) setStep('pin'); }} className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold">Hi! What&apos;s your username?</h1>
        <label htmlFor="kid-username" className="mt-5 block text-base font-semibold">Username</label>
        <input id="kid-username" value={typedName} onChange={(e) => setTypedName(e.target.value)}
               autoComplete="username" autoCapitalize="none"
               className="mt-2 w-full rounded-xl border-2 border-cg-slate/40 px-4 py-4 text-xl focus:border-cg-sage focus:outline-none focus:ring-2 focus:ring-cg-sage" />
        <button type="submit" disabled={!typedName.trim()}
                className="mt-5 w-full rounded-xl bg-cg-sage px-4 py-4 text-lg font-bold text-white disabled:opacity-50">
          Next
        </button>
        <button type="button" onClick={() => setStep('pair')} className="mt-3 w-full px-4 py-3 text-base font-semibold text-cg-sage underline">
          I have a setup code
        </button>
      </form>
    );
  }

  if (step === 'pin') {
    const who = selected?.child_name || typedName;
    return shell(
      <form onSubmit={signIn} className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <div className="text-center">
          {selected?.avatar_id && (
            <span aria-hidden="true" className="text-6xl">{AVATAR_EMOJI[selected.avatar_id] ?? '🙂'}</span>
          )}
          <h1 className="mt-2 text-2xl font-bold">Hi {who}!</h1>
          <p className="mt-1 text-base text-cg-slate">Enter your secret PIN</p>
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
          className="mt-5 w-full rounded-xl border-2 border-cg-slate/40 px-4 py-4 text-center text-3xl tracking-[0.5em] focus:border-cg-sage focus:outline-none focus:ring-2 focus:ring-cg-sage"
          aria-describedby={error ? 'pin-error' : undefined}
          aria-invalid={!!error}
        />
        {error && <p id="pin-error" role="alert" className="mt-3 text-center text-base font-medium text-cg-error">{error}</p>}
        <div className="mt-5 grid grid-cols-3 gap-3" role="group" aria-label="Number pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => pressDigit(d)}
                    className="rounded-xl bg-cg-sage-subtle py-4 text-2xl font-bold text-cg-ink active:scale-95">
              {d}
            </button>
          ))}
          <button type="button" onClick={() => setPin('')} className="rounded-xl py-4 text-base font-semibold text-cg-slate">
            Clear
          </button>
          <button type="button" onClick={() => pressDigit('0')} className="rounded-xl bg-cg-sage-subtle py-4 text-2xl font-bold text-cg-ink active:scale-95">
            0
          </button>
          <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} className="rounded-xl py-4 text-base font-semibold text-cg-slate">
            Delete
          </button>
        </div>
        <button type="submit" disabled={busy || pin.length < MIN_PIN}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-cg-sage px-4 py-4 text-lg font-bold text-white disabled:opacity-50">
          {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />} Go
        </button>
        <button type="button" onClick={() => { setPin(''); setError(null); setSelected(null); setStep(profiles.length ? 'pick' : familyFromLink ? 'name' : 'pair'); }}
                className="mt-3 w-full px-4 py-3 text-base font-semibold text-cg-sage underline">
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
                    className="flex w-full flex-col items-center gap-2 rounded-2xl bg-white p-5 shadow-sm ring-cg-sage focus-visible:outline-none focus-visible:ring-4 active:scale-95">
              <span aria-hidden="true" className="text-6xl">{AVATAR_EMOJI[p.avatar_id ?? ''] ?? '🙂'}</span>
              <span className="text-xl font-bold">{p.child_name}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setStep('pair')}
              className="mt-6 w-full rounded-xl border-2 border-dashed border-cg-slate/40 px-4 py-4 text-base font-semibold text-cg-slate">
        Add a child to this device
      </button>
    </section>
  );
}

export default function ChildLoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><Loader2 className="h-10 w-10 animate-spin text-cg-sage" aria-label="Loading" /></div>}>
      <ChildSignIn />
    </Suspense>
  );
}
