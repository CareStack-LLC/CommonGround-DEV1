'use client';

import { ChildIncomingCallBanner } from '@/components/kidcoms/child-incoming-call-banner';
import { KidSpaceThemeProvider } from '@/components/kidcoms/kidspace-theme-provider';
import { ChildSosButton } from '@/components/kidcoms/child-sos-button';
import { ChildSessionKeeper } from '@/components/kidcoms/child-session-keeper';
import { ChildConsentGate } from '@/components/consent/consent-required-screen';

export default function ChildLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <KidSpaceThemeProvider>
            <ChildSessionKeeper />
            <ChildIncomingCallBanner />
            {/* COPPA: if a parent's permission is missing or withdrawn, the
                child sees "ask a grown-up" instead of the page. The server
                refuses every child request either way. */}
            <ChildConsentGate>{children}</ChildConsentGate>
            <ChildSosButton />
        </KidSpaceThemeProvider>
    );
}
