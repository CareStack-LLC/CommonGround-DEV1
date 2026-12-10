"""
Application configuration using Pydantic Settings.
"""

from typing import List, Optional
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


# Where the ARIA 3 test stub may be switched on (see Settings.ARIA3_TEST_STUB).
ARIA3_TEST_STUB_ENVIRONMENTS = ("development", "test")
ARIA3_TEST_OUTAGE_MARKER = "[aria-test:offline]"


class Settings(BaseSettings):
    """Application settings."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore"
    )

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def strip_database_url(cls, v: str) -> str:
        """Strip whitespace/newlines from DATABASE_URL (Render env vars can have trailing newlines)."""
        return v.strip() if isinstance(v, str) else v

    # Application
    APP_NAME: str = "CommonGround"
    ENVIRONMENT: str = "development"
    DEBUG: bool = False
    SECRET_KEY: str
    API_VERSION: str = "v1"

    # Fernet key(s) for field-level encryption of sensitive child fields
    # (app/core/field_crypto.py). Comma-separated "new,old" during rotation.
    # Unset: a key is derived from SECRET_KEY (dev/test only — set it in prod).
    FIELD_ENCRYPTION_KEY: Optional[str] = None

    # Where internal worker summaries (bug triage, inbox digest) are sent.
    # Unset: they are only logged.
    ADMIN_NOTIFICATION_EMAIL: Optional[str] = None

    # Server
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # Frontend URL (used for generating invite links, etc.)
    FRONTEND_URL: str = "https://www.find-commonground.com"

    # Ed25519 private key (PEM) for cryptographically signing agreements and
    # court reports. Set in production secrets. If empty, the signing service
    # generates an ephemeral key at startup (dev only — signatures won't verify
    # across restarts).
    SIGNING_PRIVATE_KEY_PEM: str = ""

    # Trusted reverse-proxy hops in front of the app, for deriving the real
    # client IP from X-Forwarded-For without trusting client-spoofable values.
    # Verified against the live edge 2026-07-02: traffic flows
    #   client -> Cloudflare -> Render
    # and the real client IP is the 2nd entry from the RIGHT of X-Forwarded-For
    # (Cloudflare appends the real IP; Render appends Cloudflare's edge IP).
    # Set to 1 if Cloudflare is ever removed from the path.
    TRUSTED_PROXY_HOPS: int = 2

    # Secret-gated rate-limit bypass for capacity testing. Empty = disabled
    # (production default). Set to a strong random value only during a load
    # test; callers present it as the X-Loadtest-Token header. Unset it after.
    LOADTEST_BYPASS_TOKEN: str = ""

    # CORS
    ALLOWED_ORIGINS: str = "http://localhost:3000,http://localhost:3001,https://www.find-commonground.com,https://find-commonground.com,https://common-ground-blue.vercel.app,https://common-ground-git-main-teejays-projects-caad17d8.vercel.app"
    # Allow only CommonGround Vercel preview/branch URLs and production custom domain
    CORS_ORIGIN_REGEX: str = r"https://(common-ground[a-z0-9-]*\.vercel\.app|common-ground-git-[a-z0-9-]+\.vercel\.app|find-commonground\.com|www\.find-commonground\.com)$"

    @property
    def allowed_origins_list(self) -> List[str]:
        """Convert ALLOWED_ORIGINS to list, dropping localhost entries in production."""
        origins = [origin.strip() for origin in self.ALLOWED_ORIGINS.split(",")]
        if self.is_production:
            origins = [o for o in origins if "localhost" not in o and "127.0.0.1" not in o]
        return origins

    # Database
    DATABASE_URL: str
    DATABASE_ECHO: bool = False

    @property
    def async_database_url(self) -> str:
        """Convert DATABASE_URL to async driver format for SQLAlchemy."""
        url = self.DATABASE_URL.strip()
        # Render and other providers use postgres:// or postgresql://
        # SQLAlchemy async requires postgresql+asyncpg://
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+asyncpg://", 1)
        elif url.startswith("postgresql://") and "+asyncpg" not in url:
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
        return url

    # Supabase
    SUPABASE_URL: str
    SUPABASE_ANON_KEY: str
    SUPABASE_SERVICE_KEY: str

    # Redis
    REDIS_URL: str = "redis://localhost:6379"

    # AI Services (for ARIA)
    ANTHROPIC_API_KEY: Optional[str] = None
    GEMINI_API_KEY: Optional[str] = None
    ARIA_DEFAULT_PROVIDER: str = "claude"  # legacy setting; every value now means Claude

    # ARIA V2 Sentinel Shield
    ARIA_V2_ENABLED: bool = True  # Feature flag for V2 analysis pipeline
    # Generate reply suggestions after each message (LLM call). Off until a UI shows them.
    ARIA_REPLY_SUGGESTIONS_ENABLED: bool = False
    ARIA_V3_BETA_ENABLED: bool = False  # Feature flag for V3 beta features
    ARIA_JOB_MAX_RETRIES: int = 3  # aria_jobs worker retries before dead-letter

    # ARIA 3 (Claude). One pipeline for parent<->parent, adult->child,
    # child->anyone and call transcripts. Off until ARIA_ANTHROPIC_API_KEY is set,
    # because when it is on and the AI cannot be reached, adult->child messages
    # are held (not delivered) until they can be checked.
    ARIA3_ENABLED: bool = False
    # Claude models for every non-ARIA AI feature (replaced OpenAI gpt-4o-mini / gpt-4o).
    LLM_FAST_MODEL: str = "claude-haiku-5-5"
    LLM_SMART_MODEL: str = "claude-sonnet-5-5"
    # Speech-to-text for call monitoring (replaced OpenAI Whisper).
    DEEPGRAM_API_KEY: Optional[str] = None
    DEEPGRAM_MODEL: str = "nova-3"
    # "multi" follows speakers who switch between English and Spanish (slightly dearer than "en").
    DEEPGRAM_LANGUAGE: str = "multi"
    # Key used only by ARIA (so its cost can be tracked and capped separately).
    # Falls back to ANTHROPIC_API_KEY when unset.
    ARIA_ANTHROPIC_API_KEY: Optional[str] = None
    ARIA3_FAST_MODEL: str = "claude-haiku-5-5"     # checks every message
    ARIA3_CHECK_MODEL: str = "claude-sonnet-5-5"   # second opinion on hard calls
    ARIA3_FAST_TIMEOUT_S: float = 8.0
    ARIA3_CHECK_TIMEOUT_S: float = 15.0
    # Escalate to the check model when the fast model's confidence is below this.
    ARIA3_ESCALATE_BELOW_CONFIDENCE: float = 0.7
    # TEST ONLY (local proof suite and CI, which have no AI key). ARIA 3 answers
    # "allow" without calling Claude, and acts as if Claude is down for any
    # message containing ARIA3_TEST_OUTAGE_MARKER, so the hold can be proved
    # end to end. Patterns still run. Refused outside development/test: the
    # app will not start with it set anywhere else.
    ARIA3_TEST_STUB: bool = False

    @model_validator(mode="after")
    def _aria3_test_stub_is_test_only(self):
        if self.ARIA3_TEST_STUB and self.ENVIRONMENT not in ARIA3_TEST_STUB_ENVIRONMENTS:
            raise ValueError(
                "ARIA3_TEST_STUB is for local tests only; it cannot be set when "
                f"ENVIRONMENT={self.ENVIRONMENT!r}."
            )
        return self

    # Court documents are de-identified before AI extraction: names, birth
    # dates, addresses, case numbers etc. are replaced by labels and put back
    # on our side (docs/DOC_REDACTION.md). There is deliberately no setting
    # that sends a court document unredacted: turning this off turns AI
    # reading of court documents off (parents / court staff enter the details
    # by hand).
    DOC_REDACTION_ENABLED: bool = True

    # AI usage tracking (reliability batch 1) — alert-only daily token
    # budget across all providers; 0 disables the budget alert.
    AI_DAILY_TOKEN_BUDGET: int = 0

    # Stripe
    STRIPE_SECRET_KEY: Optional[str] = None
    STRIPE_PUBLISHABLE_KEY: Optional[str] = None
    # Signing secret for the generic Payments webhook endpoint (payment_intent
    # success/failure, Connect account events).
    STRIPE_WEBHOOK_SECRET: Optional[str] = None
    # Separate signing secret for the Stripe Issuing webhook endpoint
    # (`issuing_authorization.request`, `issuing_transaction.created`, etc.)
    # Stripe issues a distinct secret per webhook endpoint — you cannot share
    # one secret across multiple endpoints. If unset, the Issuing handler
    # falls back to STRIPE_WEBHOOK_SECRET (fine when only one endpoint is
    # configured in the Dashboard and you've pointed it at /webhooks/stripe/issuing).
    STRIPE_ISSUING_WEBHOOK_SECRET: Optional[str] = None

    # Mapbox (for geocoding in Silent Handoff)
    MAPBOX_API_KEY: str = ""  # Set via MAPBOX_API_KEY environment variable

    # Daily.co (for KidComs video calls)
    DAILY_API_KEY: Optional[str] = None
    DAILY_DOMAIN: str = "cg-mvp.daily.co"
    DAILY_WEBHOOK_SECRET: Optional[str] = None  # The webhook's base64 `hmac` secret
    # Paid Daily features. Both stay off on the current plan; turn on only
    # after the plan upgrade (cloud recording also needs the webhook re-pointed).
    DAILY_CLOUD_RECORDING_ENABLED: bool = False
    DAILY_TRANSCRIPTION_ENABLED: bool = False

    # Mux (KidSpace theater streaming). Token is created in the Mux dashboard
    # under Settings → Access Tokens → "Full access (video)".
    MUX_TOKEN_ID: Optional[str] = None
    MUX_TOKEN_SECRET: Optional[str] = None
    MUX_WEBHOOK_SECRET: Optional[str] = None  # For asset.ready webhooks later

    # Daily.co room cleanup scheduler (Wave 1 A8)
    DAILY_ROOM_CLEANUP_INTERVAL_MIN: int = 15   # how often the sweeper runs
    DAILY_ROOM_ABANDON_THRESHOLD_MIN: int = 60  # session age before sweep

    # Recording settings (recordings stored in Supabase Storage - call_recordings bucket)
    RECORDING_ENABLED: bool = True
    TRANSCRIPTION_ENABLED: bool = True

    # ARIA Call Monitoring - Video & Audio Supervisor
    ARIA_FRAME_CAPTURE_INTERVAL_SECONDS: int = 30
    ARIA_FRAME_RESOLUTION: str = "320x240"
    ARIA_FRAME_JPEG_QUALITY: int = 40
    ARIA_VISION_MODEL: str = "claude-haiku-4-5-20251001"
    ARIA_MAX_STRIKES: int = 3
    ARIA_SEVERE_IMMEDIATE_TERMINATE: bool = True
    ARIA_DEFAULT_SENSITIVITY: str = "moderate"  # strict, moderate, relaxed, off

    # Background scheduler: one worker process per host runs the jobs; the
    # winner holds an flock on this file (default /tmp/commonground-scheduler.lock).
    SCHEDULER_LOCK_FILE: Optional[str] = None

    # File Upload
    MAX_UPLOAD_SIZE: int = 10485760  # 10MB
    # Optional ClamAV (clamd) scanning of uploads. Unset = uploads are checked
    # by real file type only (scan_result "type_checked"). Set = every upload
    # is streamed to clamd (INSTREAM) and refused on a hit; if clamd can't be
    # reached the upload is refused (fail closed).
    CLAMAV_HOST: Optional[str] = None
    CLAMAV_PORT: int = 3310
    CLAMAV_TIMEOUT_SECONDS: float = 30.0

    # Email
    EMAIL_ENABLED: bool = False
    # Resend is the only email provider (transactional email, marketing
    # contacts/segments, lead broadcasts, delivery webhooks). Emails are logged,
    # not sent, until RESEND_API_KEY is set and EMAIL_ENABLED is true.
    RESEND_API_KEY: Optional[str] = None
    RESEND_WEBHOOK_SECRET: Optional[str] = None  # whsec_... from the Resend webhook page
    # Resend segment ids for marketing contacts (create segments in Resend,
    # then set these; unset = contact is stored without a segment).
    RESEND_SEGMENT_EARLY_ADOPTERS: Optional[str] = None
    RESEND_SEGMENT_NEWSLETTER: Optional[str] = None
    RESEND_SEGMENT_LEADS: Optional[str] = None
    RESEND_SEGMENT_PROFESSIONALS: Optional[str] = None
    RESEND_SEGMENT_USERS: Optional[str] = None
    FROM_EMAIL: str = "noreply@find-commonground.com"
    FROM_NAME: str = "CommonGround"

    # Monitoring
    SENTRY_DSN: Optional[str] = None

    # Sentry API (for bug triage). Org/project verified against the live account
    # 2026-07-02 — the old defaults ("commonground" / "commonground-frontend")
    # pointed at a nonexistent project, so every triage run 404'd unless
    # overridden in the environment.
    SENTRY_AUTH_TOKEN: Optional[str] = None
    SENTRY_ORG_SLUG: str = "commonground-s0"
    SENTRY_PROJECT_SLUG: str = "commonground"
    # Comma-separated list to triage several projects in one run (e.g. a future
    # separate frontend project). Falls back to SENTRY_PROJECT_SLUG when empty.
    SENTRY_PROJECT_SLUGS: str = ""

    # Sentry auto-resolution (guarded). When disabled, the triage worker only
    # LOGS the actions it would take (dry-run) — it never mutates Sentry. Turn on
    # deliberately once you trust the noise list + AI 'ignore' classifications.
    SENTRY_AUTO_RESOLVE_ENABLED: bool = False
    SENTRY_AUTO_RESOLVE_MAX_PER_RUN: int = 25  # safety cap on auto-actions per run

    # Google OAuth (for email monitor)
    GOOGLE_OAUTH_CLIENT_ID: Optional[str] = None
    GOOGLE_OAUTH_CLIENT_SECRET: Optional[str] = None
    GOOGLE_MONITORED_EMAILS: str = "teejay@find-commonground.com"

    # Google Analytics 4
    GA4_CLIENT_ID: Optional[str] = None
    GA4_CLIENT_SECRET: Optional[str] = None
    GA4_PROPERTY_ID: Optional[str] = None

    # Google Search Console (reuses GA4 OAuth token — scope already granted)
    # Set to the verified property identifier:
    #   URL-prefix: "https://www.find-commonground.com/"
    #   Domain:     "sc-domain:find-commonground.com"
    # If unset, defaults to FRONTEND_URL.
    SEARCH_CONSOLE_SITE: Optional[str] = None

    # Rate Limiting
    RATE_LIMIT_REQUESTS: int = 100
    RATE_LIMIT_PERIOD: int = 60  # seconds
    # Use the Redis-backed (shared-across-instances) rate limiter. Costs ~4
    # Redis commands per request. Only needed when running MORE THAN ONE app
    # instance — on a single instance the in-memory limiter is equivalent and
    # burns zero Redis commands (important on Upstash's metered free tier).
    # Flip to true when scaling horizontally.
    RATE_LIMIT_USE_REDIS: bool = False

    # JWT
    JWT_SECRET_KEY: Optional[str] = None
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 3

    # Refresh-token cookie. The access token lives in frontend memory; the
    # refresh token is delivered as an HttpOnly cookie so it is never readable
    # by JS (no localStorage XSS exfiltration). Frontend (www.find-commonground)
    # and API (api.find-commonground) are different subdomains, so the cookie
    # must be scoped to the parent domain and be SameSite=None; Secure to be sent
    # cross-subdomain. Set COOKIE_DOMAIN=.find-commonground.com in production;
    # leave empty for localhost dev (host-only cookie).
    COOKIE_DOMAIN: str = ""
    REFRESH_COOKIE_NAME: str = "cg_refresh"

    # Web Push (VAPID)
    VAPID_PUBLIC_KEY: Optional[str] = None
    VAPID_PRIVATE_KEY: Optional[str] = None
    VAPID_SUBJECT: str = "mailto:support@find-commonground.com"

    @property
    def is_production(self) -> bool:
        """Check if running in production."""
        return self.ENVIRONMENT == "production"

    @property
    def is_development(self) -> bool:
        """Check if running in development."""
        return self.ENVIRONMENT == "development"


# Create global settings instance
settings = Settings()
