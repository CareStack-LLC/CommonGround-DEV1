import * as Sentry from "@sentry/nextjs";
import { scrubSentryEvent } from "@/components/analytics/sentry-scrub";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_ENVIRONMENT || "development",
  release: `commonground-frontend@${process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0"}`,

  // No user data, IPs, cookies or query strings (docs/legal/TRACKING_INVENTORY.md).
  sendDefaultPii: false,
  beforeSend: (event) => scrubSentryEvent(event),
  beforeSendTransaction: (event) => scrubSentryEvent(event),

  // Performance: sample 20% in prod
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.2 : 1.0,

  // Don't send from local development
  enabled: process.env.NODE_ENV === "production",
});
