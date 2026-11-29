import type { Metadata, Viewport } from "next";
import dynamic from "next/dynamic";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import {
  Fraunces,
  Atkinson_Hyperlegible_Next,
  Andika,
  DM_Mono,
} from "next/font/google";
import { RouteA11y } from "@/components/a11y/route-a11y";

/* ── Lazy-loaded client components ─────────────────────────────────
 * Heavy providers (WebSocket, Realtime, Notification, Subscription)
 * and non-critical client components are loaded dynamically so their
 * JS doesn't block the initial render of marketing pages.
 * ------------------------------------------------------------------- */
const AppProviders = dynamic(
  () => import("@/components/app-providers"),
  { ssr: true },
);

/* ── Self-hosted Google Fonts via next/font ────────────────────────────
 * Eliminates render-blocking <link> to fonts.googleapis.com.
 * Each font is subset to latin, loaded with font-display:swap,
 * and served from the same origin as the page.
 * ------------------------------------------------------------------- */

/* Fraunces: headings (soft, warm serif; variable optical size).
 * Atkinson Hyperlegible Next: body and UI (built for low-vision readers).
 * Andika: KidSpace (letterforms designed for children learning to read). */
const fraunces = Fraunces({
  subsets: ["latin"],
  axes: ["opsz", "SOFT"],
  display: "swap",
  variable: "--font-fraunces",
  preload: true,
});

const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  display: "swap",
  // next/font has no metrics for this family yet, so name the fallback.
  adjustFontFallback: false,
  fallback: ["system-ui", "-apple-system", "sans-serif"],
  variable: "--font-atkinson",
  preload: true,
});

const andika = Andika({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
  variable: "--font-andika",
  preload: false,
});

const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-dm-mono",
  preload: false,
});

/* ── Viewport — required for mobile PageSpeed ─────────────────────── */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  // Extend under the notch / home indicator so env(safe-area-inset-*) works and
  // the installed app feels edge-to-edge native.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "var(--background)" },
    { media: "(prefers-color-scheme: dark)", color: "var(--foreground)" },
  ],
};

export const metadata: Metadata = {
  title: "CommonGround | The Calm Way to Co-Parent",
  description: "Free co-parenting app with AI-powered messaging, shared custody calendar, expense tracking, and court-ready documentation. Peaceful tools that put your children first.",
  keywords: ["co-parenting", "co-parenting app", "free co-parenting app", "custody calendar", "co-parenting communication", "child custody app", "shared parenting", "court-ready records", "ARIA", "family law", "expense tracking"],
  authors: [{ name: "CommonGround" }],
  metadataBase: new URL("https://www.find-commonground.com"),
  applicationName: "CommonGround",
  // PWA: links the web app manifest and configures the iOS standalone shell so
  // "Add to Home Screen" launches full-screen with the right title + status bar.
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "CommonGround",
    statusBarStyle: "default",
  },
  // Next emits the modern `mobile-web-app-capable`, but iOS Safari still needs
  // the legacy apple meta to launch full-screen from the home screen.
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-icon.png",
  },
  openGraph: {
    title: "CommonGround | The Calm Way to Co-Parent",
    description: "Free co-parenting tools with AI-powered messaging, shared calendar, and court-ready documentation. Built by parents, for parents.",
    type: "website",
    siteName: "CommonGround",
  },
  twitter: {
    card: "summary",
    title: "CommonGround | The Calm Way to Co-Parent",
    description: "Peaceful co-parenting tools that put your children first.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${atkinson.variable} ${andika.variable} ${dmMono.variable}`}
    >
      <head>
        {/* Google Analytics (gtag.js) — G-Y3BC0JNN56.
            The dataLayer stub is eager (events queue immediately), but the
            gtag.js download+eval (~650ms main-thread on mobile) is deferred
            to browser idle after load so it stays off the critical path.
            Queued events flush automatically once the script arrives. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', 'G-Y3BC0JNN56');
              (function() {
                var loaded = false;
                function loadGtag() {
                  if (loaded) return;
                  loaded = true;
                  var s = document.createElement('script');
                  s.async = true;
                  s.src = 'https://www.googletagmanager.com/gtag/js?id=G-Y3BC0JNN56';
                  document.head.appendChild(s);
                }
                function schedule() {
                  if ('requestIdleCallback' in window) {
                    requestIdleCallback(loadGtag, { timeout: 5000 });
                  } else {
                    setTimeout(loadGtag, 2500);
                  }
                }
                if (document.readyState === 'complete') { schedule(); }
                else { window.addEventListener('load', schedule, { once: true }); }
              })();
            `,
          }}
        />
        {/* Dark mode detection */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  // Light mode only for now (lib/theme.ts DARK_MODE_ENABLED).
                  document.documentElement.classList.remove('dark');
                } catch(e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="antialiased">
        {/* Skip link (WCAG 2.4.1) — visually hidden until keyboard-focused. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-slate-900 focus:shadow-lg focus:ring-2 focus:ring-cg-sage"
        >
          Skip to main content
        </a>
        <AuthProvider>
          <AppProviders>
            {/* Focus target for the skip link; a div (not <main>) so pages
                that render their own <main> don't create nested landmarks. */}
            <div id="main-content" tabIndex={-1}>{children}</div>
            <RouteA11y />
          </AppProviders>
        </AuthProvider>
      </body>
    </html>
  );
}
