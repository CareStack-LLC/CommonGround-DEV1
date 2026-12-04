'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { authAPI, usersAPI, setAuthTokens } from '@/lib/api';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Auth Sync Page
 *
 * After the server-side PKCE code exchange in /auth/callback (route.ts),
 * the Supabase session is stored in cookies. This page:
 *  1. Reads the session from cookies via supabase.auth.getSession()
 *  2. Calls our backend oauthSync() to create/update the user record
 *  3. Stores backend tokens in localStorage
 *  4. Redirects to the dashboard (or `next` param)
 */
function AuthSyncContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [status, setStatus] = useState('Setting up your account…');
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        // Only allow same-origin relative redirects. A raw `next` fed into
        // window.location.href is an open-redirect: `?next=https://evil.com`
        // (or `//evil.com`) would bounce a freshly-authenticated user off-site.
        const rawNext = searchParams.get('next') || '/dashboard';
        const next =
            rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/dashboard';

        async function syncUser() {
            try {
                setStatus('Checking your sign-in…');

                // Session should already be in cookies from the Route Handler
                const { data: { session }, error: sessionError } = await supabase.auth.getSession();

                if (sessionError) throw sessionError;
                if (!session) {
                    throw new Error("No session: we couldn't confirm your sign-in. Go back to sign in and try again.");
                }

                const { user } = session;
                setStatus('Setting up your account…');

                // Age gate carried from the sign-up page through the OAuth
                // redirect. Only used if this sign-in creates a new account.
                let ageGate: { age_attested?: boolean; date_of_birth?: string } = {};
                try {
                    const raw = sessionStorage.getItem('cg_signup_age');
                    if (raw) ageGate = JSON.parse(raw);
                    sessionStorage.removeItem('cg_signup_age');
                } catch {
                    // storage unavailable: a new account will be refused
                }

                // Sync user with our backend
                const response = await authAPI.oauthSync({
                    access_token: session.access_token,
                    supabase_id: user.id,
                    email: user.email || '',
                    first_name:
                        (user.user_metadata?.full_name as string)?.split(' ')[0] ||
                        (user.user_metadata?.name as string)?.split(' ')[0] ||
                        user.email?.split('@')[0] ||
                        'User',
                    last_name:
                        (user.user_metadata?.full_name as string)?.split(' ').slice(1).join(' ') ||
                        (user.user_metadata?.name as string)?.split(' ').slice(1).join(' ') ||
                        '',
                    avatar_url:
                        (user.user_metadata?.avatar_url as string) ||
                        (user.user_metadata?.picture as string) ||
                        undefined,
                    ...ageGate,
                });

                // Store backend tokens
                if (response.access_token) {
                    setAuthTokens(response.access_token);
                }
                if (response.user) {
                    localStorage.setItem('user', JSON.stringify(response.user));
                }

                // Determine redirect: admin → superadmin, professional → pro dashboard
                let destination = next;
                if (next === '/dashboard') {
                    try {
                        const profileData = await usersAPI.getProfile();
                        if (profileData?.is_admin) {
                            destination = '/superadmin';
                        } else if (profileData?.is_professional) {
                            destination = '/professional/dashboard';
                        }
                    } catch {
                        // Profile fetch failed — use default redirect
                    }
                }

                setStatus('Signed in. Taking you to CommonGround…');
                await new Promise(resolve => setTimeout(resolve, 400));
                // Full page navigation so AuthProvider re-initializes
                // and picks up the newly-stored tokens from localStorage.
                window.location.href = destination;

            } catch (err) {
                console.error('[auth/sync] error:', err);
                const msg = err instanceof Error ? err.message : 'Authentication sync failed';
                // New account refused by the age gate: say so, don't forward.
                if (/18 or older|date of birth/i.test(msg)) {
                    setError(
                        `${msg} To create an account, start from the sign-up page and confirm you are 18 or older.`
                    );
                    return;
                }
                // If the backend sync fails but we have a session, still try to forward
                // the user. They might already exist or the backend might not be critical.
                if (!msg.includes('No session')) {
                    console.warn('[auth/sync] Backend sync failed, redirecting anyway:', msg);
                    // Full page navigation so AuthProvider re-initializes
                // and picks up the newly-stored tokens from localStorage.
                window.location.href = next;
                } else {
                    setError("We couldn't confirm your sign-in. Go back to sign in and try again.");
                }
            }
        }

        void syncUser();
    }, [router, searchParams]);

    if (error) {
        return (
            <main className="min-h-screen flex items-center justify-center bg-background px-4">
                <div className="max-w-md w-full p-8 bg-card border border-border rounded-2xl text-center">
                    <h1 className="text-xl font-semibold text-foreground mb-2">Sign-in didn&apos;t finish</h1>
                    <p role="alert" className="text-muted-foreground mb-6">{error}</p>
                    <Button type="button" className="w-full" onClick={() => router.push('/login')}>
                        Back to sign in
                    </Button>
                </div>
            </main>
        );
    }

    return (
        <main className="min-h-screen flex items-center justify-center bg-background px-4">
            <div role="status" className="max-w-md w-full p-8 bg-card border border-border rounded-2xl text-center">
                <Loader2 className="mx-auto h-10 w-10 animate-spin text-cg-sage mb-4" aria-hidden="true" />
                <h1 className="text-xl font-semibold text-foreground">{status}</h1>
                <p className="mt-2 text-muted-foreground">This only takes a moment.</p>
            </div>
        </main>
    );
}

export default function AuthSyncPage() {
    return (
        <Suspense
            fallback={
                <div role="status" className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background text-muted-foreground">
                    <Loader2 className="h-10 w-10 animate-spin text-cg-sage" aria-hidden="true" />
                    <span>Finishing sign-in…</span>
                </div>
            }
        >
            <AuthSyncContent />
        </Suspense>
    );
}
