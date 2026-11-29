"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  User,
  CreditCard,
  Building2,
  Plug,
  ChevronRight,
  Mail,
  Globe,
  Phone,
  MapPin,
  Shield,
  Bell,
  Key,
  Users,
  FolderOpen,
  CheckCircle2,
  XCircle,
  Loader2,
  UserPlus,
  ExternalLink,
  Calendar,
  TrendingUp,
  AlertCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useProfessionalAuth } from "../layout";
import { cn } from "@/lib/utils";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ─── Types ───────────────────────────────────────────────────────────────────

type Profile = ReturnType<typeof useProfessionalAuth>["profile"];

interface TierUsage {
  tier: string;
  cases: { active: number; max: number; remaining: number };
  team_members: { max: number };
  subscription_status: string;
  subscription_ends_at: string | null;
  features: Record<string, boolean>;
}

interface FirmData {
  id: string;
  name: string;
  type: string;
  email: string;
  phone: string;
  website: string;
  address_line1: string;
  address_city: string;
  address_state: string;
  address_zip: string;
  directory_listed: boolean;
}

interface TeamMember {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
  status: string;
  professional_type: string;
  joined_at: string;
}

// ─── Tabs ────────────────────────────────────────────────────────────────────

const TABS = [
  { id: "account", label: "Account", icon: User },
  { id: "subscription", label: "Subscription", icon: CreditCard },
  { id: "firm", label: "Firm and team", icon: Building2 },
  { id: "integrations", label: "Integrations", icon: Plug },
] as const;

type TabId = (typeof TABS)[number]["id"];

// ─── Plan Data ───────────────────────────────────────────────────────────────

const TIER_ORDER = ["starter", "solo", "small_firm", "mid_size", "enterprise"];
const PLANS: Record<string, { name: string; monthlyPrice: string; annualPrice: string; cases: number | string; team: number | string; featureCount: number; isEnterprise?: boolean }> = {
  starter: { name: "Starter", monthlyPrice: "Free", annualPrice: "Free", cases: 3, team: 0, featureCount: 6 },
  solo: { name: "Solo", monthlyPrice: "$49/mo", annualPrice: "$41/mo", cases: 15, team: 0, featureCount: 10 },
  small_firm: { name: "Firm", monthlyPrice: "$249/mo", annualPrice: "$208/mo", cases: 50, team: 5, featureCount: 15 },
  mid_size: { name: "Mid-size", monthlyPrice: "$599/mo", annualPrice: "$499/mo", cases: 150, team: 15, featureCount: 18 },
  enterprise: { name: "Enterprise", monthlyPrice: "Custom", annualPrice: "Custom", cases: "Unlimited", team: 50, featureCount: 21, isEnterprise: true },
};

const FEATURE_LABELS: Record<string, string> = {
  basic_dashboard: "Dashboard and analytics", case_management: "Case management", messaging: "Secure messaging",
  basic_reporting: "Basic reports", calendar: "Calendar and events", directory_listing: "Directory listing",
  ocr_processing: "Court-order import (OCR)", advanced_reporting: "Advanced reports", custom_templates: "Custom templates",
  aria_intake: "ARIA intake", team_management: "Team management", firm_branding: "Firm branding",
  case_queue: "Case queue and dispatch", call_recording: "Call recording", compliance_exports: "Compliance exports",
  bulk_operations: "Bulk operations", multi_firm: "Multi-firm support", api_access: "API access",
  priority_support: "Priority support", featured_listing: "Featured directory listing", white_label: "White-label options",
};

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner", admin: "Admin", attorney: "Attorney", paralegal: "Paralegal",
  intake_coordinator: "Intake coordinator", read_only: "View only",
};

const MEMBER_STATUS_LABELS: Record<string, string> = {
  active: "Active", invited: "Invited", pending: "Pending", inactive: "Inactive", removed: "Removed",
};

const FIRM_TYPE_LABELS: Record<string, string> = {
  law_firm: "Law firm", mediation_practice: "Mediation practice",
  court_services: "Court services", solo_practice: "Solo practice",
};

function sentenceCase(value: string): string {
  const lower = value.replace(/_/g, " ").toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function formatFullDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// ─── Settings Hub ────────────────────────────────────────────────────────────

function SettingsContent() {
  const { token, profile } = useProfessionalAuth();
  const searchParams = useSearchParams();
  const router = useRouter();

  const tabParam = searchParams.get("tab") as TabId | null;
  const [activeTab, setActiveTab] = useState<TabId>(tabParam && TABS.some(t => t.id === tabParam) ? tabParam : "account");

  // Data
  const [usage, setUsage] = useState<TierUsage | null>(null);
  const [firm, setFirm] = useState<FirmData | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Subscription
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Firm editing
  const [firmEditing, setFirmEditing] = useState(false);
  const [firmDraft, setFirmDraft] = useState<Partial<FirmData>>({});
  const [firmSaving, setFirmSaving] = useState(false);
  const [firmError, setFirmError] = useState<string | null>(null);

  // Invite
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("attorney");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Fetch all data
  useEffect(() => {
    if (!token) return;
    const load = async () => {
      setIsLoading(true);
      try {
        const [usageRes, profileRes] = await Promise.all([
          fetch(`${API_BASE}/api/v1/professional/tier/usage`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_BASE}/api/v1/professional/profile`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        if (usageRes.ok) setUsage(await usageRes.json());

        if (profileRes.ok) {
          const pd = await profileRes.json();
          const firms = pd.firms || [];
          if (firms.length > 0) {
            const f = firms[0];
            setFirm(f);
            setFirmDraft(f);
            // Fetch members
            try {
              const membersRes = await fetch(`${API_BASE}/api/v1/professional/firms/${f.id}/members`, {
                headers: { Authorization: `Bearer ${token}` },
              });
              if (membersRes.ok) {
                const md = await membersRes.json();
                setMembers(Array.isArray(md) ? md : md.members || []);
              }
            } catch { /* member list stays empty */ }
          }
        }
      } catch (err) {
        console.error("Settings load error:", err);
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [token]);

  const handleTabChange = (tab: TabId) => {
    setActiveTab(tab);
    router.replace(`/professional/settings?tab=${tab}`, { scroll: false });
  };

  // Checkout — uses the professional subscription endpoint
  const handleCheckout = async (planCode: string) => {
    if (!token) return;
    setCheckoutLoading(planCode);
    setCheckoutError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/subscription/checkout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ plan_code: planCode, billing_period: billingCycle === "annual" ? "annual" : "monthly" }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        console.error("Checkout error:", err?.detail || res.status);
        setCheckoutError("We couldn't open checkout for this plan. Try again, or contact support if it keeps happening.");
        return;
      }
      const data = await res.json();
      if (data.checkout_url) window.location.href = data.checkout_url;
    } catch (err) {
      console.error("Checkout error:", err);
      setCheckoutError("We couldn't open checkout. Check your connection and try again.");
    } finally {
      setCheckoutLoading(null);
    }
  };

  // Firm save
  const handleFirmSave = async () => {
    if (!token || !firm) return;
    setFirmSaving(true);
    setFirmError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/firms/${firm.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(firmDraft),
      });
      if (res.ok) {
        const updated = await res.json();
        setFirm(updated);
        setFirmEditing(false);
      } else {
        setFirmError("We couldn't save the firm details. Only firm owners and admins can change them. Try again.");
      }
    } catch (err) {
      console.error("Firm save error:", err);
      setFirmError("We couldn't save the firm details. Check your connection and try again.");
    } finally {
      setFirmSaving(false);
    }
  };

  // Invite member
  const handleInvite = async () => {
    if (!token || !firm || !inviteEmail) return;
    setInviting(true);
    setInviteError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/firms/${firm.id}/members/invite`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      if (res.ok) {
        setShowInvite(false);
        setInviteEmail("");
        // Refresh members
        const membersRes = await fetch(`${API_BASE}/api/v1/professional/firms/${firm.id}/members`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (membersRes.ok) {
          const md = await membersRes.json();
          setMembers(Array.isArray(md) ? md : md.members || []);
        }
      } else {
        setInviteError("We couldn't send this invitation. Check the email address and your team limit, then try again.");
      }
    } catch (err) {
      console.error("Invite error:", err);
      setInviteError("We couldn't send this invitation. Check your connection and try again.");
    } finally {
      setInviting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">Loading your settings…</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="font-serif text-2xl font-bold text-foreground tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">Your account, subscription, firm and integrations.</p>
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Sidebar Tabs — desktop: vertical, mobile: horizontal pills */}
        <nav className="lg:w-56 shrink-0" aria-label="Settings sections">
          {/* Mobile: horizontal scroll */}
          <div className="flex lg:hidden gap-2 overflow-x-auto pb-2 -mx-1 px-1">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  type="button"
                  key={tab.id}
                  onClick={() => handleTabChange(tab.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex items-center gap-2 px-4 min-h-11 rounded-xl text-sm font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? "bg-cg-sage text-white"
                      : "bg-card text-foreground border border-border hover:border-cg-sage/30"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Desktop: vertical sidebar */}
          <div className="hidden lg:flex flex-col gap-1 bg-card rounded-2xl border border-border p-2">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  type="button"
                  key={tab.id}
                  onClick={() => handleTabChange(tab.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex items-center gap-3 px-4 min-h-11 rounded-xl text-sm font-medium transition-colors text-left ${
                    isActive
                      ? "bg-background text-foreground border-l-[3px] border-l-cg-sage"
                      : "text-muted-foreground hover:bg-muted/50 border-l-[3px] border-l-transparent"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${isActive ? "text-cg-sage" : "text-muted-foreground"}`} aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Content Panel */}
        <div className="flex-1 min-w-0">
          {activeTab === "account" && <AccountTab profile={profile} />}
          {activeTab === "subscription" && (
            <SubscriptionTab
              usage={usage}
              billingCycle={billingCycle}
              setBillingCycle={setBillingCycle}
              checkoutLoading={checkoutLoading}
              checkoutError={checkoutError}
              handleCheckout={handleCheckout}
              token={token}
            />
          )}
          {activeTab === "firm" && (
            <FirmTab
              firm={firm}
              firmDraft={firmDraft}
              setFirmDraft={setFirmDraft}
              firmEditing={firmEditing}
              setFirmEditing={setFirmEditing}
              firmSaving={firmSaving}
              firmError={firmError}
              handleFirmSave={handleFirmSave}
              members={members}
              showInvite={showInvite}
              setShowInvite={setShowInvite}
              inviteEmail={inviteEmail}
              setInviteEmail={setInviteEmail}
              inviteRole={inviteRole}
              setInviteRole={setInviteRole}
              inviting={inviting}
              inviteError={inviteError}
              handleInvite={handleInvite}
              usage={usage}
            />
          )}
          {activeTab === "integrations" && <IntegrationsTab />}
        </div>
      </div>
    </div>
  );
}

// ─── Account Tab ─────────────────────────────────────────────────────────────

function AccountTab({ profile }: { profile: Profile }) {
  const fullName = `${profile?.user_first_name || ""} ${profile?.user_last_name || ""}`.trim();
  const browserTimeZone =
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";

  return (
    <div className="space-y-4">
      <Card className="border border-border rounded-2xl">
        <CardHeader className="pb-3">
          <CardTitle className="text-base text-foreground">Personal information</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid sm:grid-cols-2 gap-4">
            <div>
              <dt className="text-sm text-muted-foreground">Name</dt>
              <dd className="text-sm font-medium text-foreground mt-1">{fullName || "Not set"}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Email</dt>
              <dd className="text-sm font-medium text-foreground mt-1">{profile?.user_email || "Not set"}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Professional type</dt>
              <dd className="text-sm font-medium text-foreground mt-1">
                {sentenceCase(profile?.professional_type || "attorney")}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Time zone (this browser)</dt>
              <dd className="text-sm font-medium text-foreground mt-1">
                {browserTimeZone || "Not available"}
              </dd>
            </div>
          </dl>
          <div className="pt-2">
            <Link
              href="/professional/profile"
              className={cn(buttonVariants({ variant: "outline" }), "rounded-lg text-sm")}
            >
              Edit directory profile <ChevronRight className="h-4 w-4 ml-1" aria-hidden="true" />
            </Link>
          </div>
        </CardContent>
      </Card>

      <Card className="border border-border rounded-2xl">
        <CardHeader className="pb-3">
          <CardTitle className="text-base text-foreground">Security and preferences</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <Link href="/forgot-password" className="flex items-center justify-between p-3 rounded-xl hover:bg-muted/50 transition-colors group">
              <div className="flex items-center gap-3">
                <Key className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-foreground">Change password</p>
                  <p className="text-sm text-muted-foreground">We email you a link to set a new password.</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
            </Link>
            <Link href="/professional/notifications/preferences" className="flex items-center justify-between p-3 rounded-xl hover:bg-muted/50 transition-colors group">
              <div className="flex items-center gap-3">
                <Bell className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-foreground">Notification preferences</p>
                  <p className="text-sm text-muted-foreground">Email, in-app, push and SMS settings</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
            </Link>
            <div className="flex items-center gap-3 p-3 rounded-xl bg-background">
              <Shield className="h-5 w-5 text-cg-sage" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-foreground">Activity log</p>
                <p className="text-sm text-muted-foreground">Your actions in the professional portal are recorded in the case audit log.</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ─── Subscription Tab ────────────────────────────────────────────────────────

function SubscriptionTab({
  usage, billingCycle, setBillingCycle, checkoutLoading, checkoutError, handleCheckout, token,
}: {
  usage: TierUsage | null;
  billingCycle: "monthly" | "annual";
  setBillingCycle: (c: "monthly" | "annual") => void;
  checkoutLoading: string | null;
  checkoutError: string | null;
  handleCheckout: (planCode: string) => void;
  token: string | null;
}) {
  const [portalError, setPortalError] = useState<string | null>(null);

  if (!usage) {
    return (
      <p role="alert" className="text-sm text-muted-foreground py-8 text-center">
        We couldn&apos;t load your subscription details. Refresh the page to try again.
      </p>
    );
  }

  const currentPlan = PLANS[usage.tier] || PLANS.starter;
  const casePercent = usage.cases.max > 0 ? Math.min(100, (usage.cases.active / usage.cases.max) * 100) : 0;
  const isNearLimit = casePercent >= 80;
  const isUnlimitedCases = usage.cases.max >= 999999;
  const enabledFeatureCount = Object.values(usage.features).filter(Boolean).length;
  const totalFeatureCount = Object.keys(usage.features).length;

  const openBillingPortal = async () => {
    if (!token) return;
    setPortalError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/subscription/portal`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.portal_url) window.open(data.portal_url, "_blank", "noopener,noreferrer");
      else setPortalError("We couldn't open the billing portal. Try again in a moment.");
    } catch (err) {
      console.error("Portal error:", err);
      setPortalError("We couldn't open the billing portal. Check your connection and try again.");
    }
  };

  return (
    <div className="space-y-4">
      {/* Plan Cards — moved to top */}
      <Card className="rounded-2xl border border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-cg-sage" aria-hidden="true" /> Choose your plan
            </CardTitle>
            <div className="flex items-center gap-1 bg-muted rounded-full p-0.5" role="group" aria-label="Billing period">
              {(["monthly", "annual"] as const).map((cycle) => (
                <button
                  type="button"
                  key={cycle}
                  onClick={() => setBillingCycle(cycle)}
                  aria-pressed={billingCycle === cycle}
                  className={`px-3 min-h-9 rounded-full text-sm font-medium transition-colors ${billingCycle === cycle ? "bg-cg-sage text-white" : "text-foreground"}`}
                >
                  {cycle === "monthly" ? "Monthly" : "Annual (2 months free)"}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {checkoutError && (
            <p role="alert" className="mb-3 flex items-start gap-2 text-sm text-cg-error">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              {checkoutError}
            </p>
          )}
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {TIER_ORDER.map((tierKey) => {
              const plan = PLANS[tierKey];
              const isCurrent = tierKey === usage.tier;
              const price = billingCycle === "monthly" ? plan.monthlyPrice : plan.annualPrice;
              const canCheckout = tierKey !== "starter" && !plan.isEnterprise;
              return (
                <li key={tierKey} className={`relative rounded-xl border p-4 flex flex-col ${isCurrent ? "border-cg-sage bg-background ring-1 ring-cg-sage/20" : "border-border hover:border-cg-sage/30"}`}>
                  {isCurrent && <Badge className="absolute -top-2 left-1/2 -translate-x-1/2 bg-cg-sage text-white border-0 text-xs px-2">Current plan</Badge>}
                  <h3 className="text-sm font-bold text-foreground">{plan.name}</h3>
                  <p className="text-lg font-bold text-foreground mt-1">{price}</p>
                  <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground flex-1">
                    <li className="flex items-center gap-1.5"><FolderOpen className="h-3 w-3 text-cg-sage" aria-hidden="true" />{plan.cases} cases</li>
                    <li className="flex items-center gap-1.5"><Users className="h-3 w-3 text-cg-sage" aria-hidden="true" />{plan.team === 0 ? "1 user" : `${plan.team} team members`}</li>
                    <li className="flex items-center gap-1.5"><CheckCircle2 className="h-3 w-3 text-cg-sage" aria-hidden="true" />{plan.featureCount} of 21 features</li>
                  </ul>
                  <div className="mt-3">
                    {isCurrent ? (
                      <Button disabled variant="outline" className="w-full text-sm rounded-lg">Current plan</Button>
                    ) : plan.isEnterprise ? (
                      <a
                        href="mailto:sales@find-commonground.com?subject=Enterprise%20Inquiry"
                        className={cn(buttonVariants(), "w-full bg-cg-ink hover:bg-cg-slate text-white text-sm rounded-lg")}
                      >
                        <Mail className="h-4 w-4 mr-1" aria-hidden="true" />Contact sales
                      </a>
                    ) : canCheckout ? (
                      <Button
                        onClick={() => handleCheckout(tierKey)}
                        disabled={checkoutLoading === tierKey}
                        className="w-full text-sm rounded-lg"
                      >
                        {checkoutLoading === tierKey ? (
                          <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening checkout…</>
                        ) : (
                          <>{`Switch to ${plan.name}`}</>
                        )}
                      </Button>
                    ) : (
                      <Button disabled variant="outline" className="w-full text-sm rounded-lg">Free</Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {/* Usage */}
      <div className="grid sm:grid-cols-2 gap-4">
        <Card className={`rounded-2xl border ${isNearLimit ? "border-cg-amber" : "border-border"}`}>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-foreground flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Active cases
              </span>
              <span className="text-sm font-semibold">
                {usage.cases.active} of {isUnlimitedCases ? "unlimited" : usage.cases.max}
              </span>
            </div>
            <Progress
              value={casePercent}
              aria-label={`Active cases: ${usage.cases.active} of ${isUnlimitedCases ? "unlimited" : usage.cases.max}`}
              className={`h-2 ${isNearLimit ? "[&>div]:bg-cg-amber" : ""}`}
            />
            <p className="text-sm text-muted-foreground mt-2">
              {usage.cases.remaining >= 999999
                ? "No case limit"
                : `${usage.cases.remaining} ${usage.cases.remaining === 1 ? "case" : "cases"} remaining`}
              {isNearLimit && !isUnlimitedCases ? " · Near your plan limit" : ""}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border border-border">
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-foreground flex items-center gap-2">
                <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Team members
              </span>
              <span className="text-sm font-semibold">{usage.team_members.max >= 999999 ? "Unlimited" : `Up to ${usage.team_members.max}`}</span>
            </div>
            <p className="text-sm text-muted-foreground">
              {usage.team_members.max === 0 ? "Team features start on the Firm plan." : `You can invite up to ${usage.team_members.max} team members.`}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Features */}
      <Card className="rounded-2xl border border-border">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold text-foreground">Features included</CardTitle>
          <CardDescription className="text-sm">
            Your {currentPlan.name} plan includes {enabledFeatureCount} of {totalFeatureCount} features.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {Object.entries(usage.features).map(([feature, enabled]) => (
              <li key={feature} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm ${enabled ? "text-foreground" : "text-muted-foreground"}`}>
                {enabled
                  ? <CheckCircle2 className="h-4 w-4 text-cg-sage shrink-0" aria-hidden="true" />
                  : <XCircle className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />}
                <span className="sr-only">{enabled ? "Included: " : "Not included: "}</span>
                {FEATURE_LABELS[feature] || sentenceCase(feature)}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {/* Billing History */}
      <Card className="rounded-2xl border border-border">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Billing history
            </CardTitle>
            <Badge className="bg-muted text-muted-foreground border-0 text-xs">
              {usage.subscription_status === "active" ? "Active" : "Free plan"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {usage.tier === "starter" ? (
            <div className="py-6 text-center">
              <CreditCard className="h-8 w-8 text-muted-foreground mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-foreground">No billing history</p>
              <p className="text-sm text-muted-foreground mt-1">Invoices appear here once you are on a paid plan.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {/* Current subscription info */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-background">
                <div>
                  <p className="text-sm font-medium text-foreground">{currentPlan.name} plan</p>
                  <p className="text-sm text-muted-foreground">
                    {billingCycle === "monthly" ? currentPlan.monthlyPrice : currentPlan.annualPrice}
                    {" · "}
                    {usage.subscription_status === "active" ? "Active" : "Inactive"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-muted-foreground">
                    {usage.subscription_ends_at
                      ? `Renews ${formatFullDate(usage.subscription_ends_at)}`
                      : "No renewal date"}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground pt-1">
                For invoices and payment methods,{" "}
                <button
                  type="button"
                  onClick={openBillingPortal}
                  className="text-cg-sage hover:underline font-medium"
                >
                  open the billing portal
                </button>.
              </p>
              {portalError && (
                <p role="alert" className="text-sm text-cg-error">{portalError}</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ─── Firm & Team Tab ─────────────────────────────────────────────────────────

interface FirmTabProps {
  firm: FirmData | null;
  firmDraft: Partial<FirmData>;
  setFirmDraft: (draft: Partial<FirmData>) => void;
  firmEditing: boolean;
  setFirmEditing: (editing: boolean) => void;
  firmSaving: boolean;
  firmError: string | null;
  handleFirmSave: () => void;
  members: TeamMember[];
  showInvite: boolean;
  setShowInvite: (show: boolean) => void;
  inviteEmail: string;
  setInviteEmail: (email: string) => void;
  inviteRole: string;
  setInviteRole: (role: string) => void;
  inviting: boolean;
  inviteError: string | null;
  handleInvite: () => void;
  usage: TierUsage | null;
}

function FirmTab({
  firm, firmDraft, setFirmDraft, firmEditing, setFirmEditing, firmSaving, firmError, handleFirmSave,
  members, showInvite, setShowInvite, inviteEmail, setInviteEmail, inviteRole, setInviteRole, inviting, inviteError, handleInvite,
  usage,
}: FirmTabProps) {
  if (!firm) {
    return (
      <Card className="rounded-2xl border border-border">
        <CardContent className="py-12 text-center">
          <Building2 className="h-10 w-10 text-muted-foreground mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-base font-semibold text-foreground">No firm yet</h2>
          <p className="text-sm text-muted-foreground mt-1 mb-4">Your firm details and team appear here once you create a firm.</p>
          <Link href="/professional/firm/new" className={cn(buttonVariants(), "rounded-xl")}>
            Create a firm
          </Link>
        </CardContent>
      </Card>
    );
  }

  const teamMax = usage?.team_members?.max ?? 0;
  const selectClass =
    "w-full h-11 border border-border rounded-xl bg-card px-3 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage";

  return (
    <div className="space-y-4">
      {/* Firm Info */}
      <Card className="rounded-2xl border border-border">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base text-foreground">{firm.name || "Your firm"}</CardTitle>
            {!firmEditing ? (
              <Button variant="outline" className="rounded-lg text-sm" onClick={() => setFirmEditing(true)}>
                Edit firm details
              </Button>
            ) : (
              <div className="flex gap-2">
                <Button variant="outline" className="rounded-lg text-sm" onClick={() => { setFirmEditing(false); setFirmDraft(firm); }}>
                  Cancel
                </Button>
                <Button className="rounded-lg text-sm" onClick={handleFirmSave} disabled={firmSaving}>
                  {firmSaving ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Saving…</> : "Save firm details"}
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {firmError && (
            <p role="alert" className="flex items-start gap-2 text-sm text-cg-error">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              {firmError}
            </p>
          )}
          {firmEditing ? (
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="firm-name" className="text-sm text-muted-foreground">Firm name</Label>
                <Input id="firm-name" value={firmDraft.name || ""} onChange={(e) => setFirmDraft({ ...firmDraft, name: e.target.value })} className="border-border" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="firm-type" className="text-sm text-muted-foreground">Firm type</Label>
                <select id="firm-type" value={firmDraft.type || ""} onChange={(e) => setFirmDraft({ ...firmDraft, type: e.target.value })}
                  className={selectClass}>
                  {Object.entries(FIRM_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="firm-email" className="text-sm text-muted-foreground">Email</Label>
                <Input id="firm-email" type="email" value={firmDraft.email || ""} onChange={(e) => setFirmDraft({ ...firmDraft, email: e.target.value })} className="border-border" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="firm-phone" className="text-sm text-muted-foreground">Phone</Label>
                <Input id="firm-phone" type="tel" value={firmDraft.phone || ""} onChange={(e) => setFirmDraft({ ...firmDraft, phone: e.target.value })} className="border-border" />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="firm-website" className="text-sm text-muted-foreground">Website</Label>
                <Input id="firm-website" type="url" value={firmDraft.website || ""} onChange={(e) => setFirmDraft({ ...firmDraft, website: e.target.value })} className="border-border" />
              </div>
            </div>
          ) : (
            <dl className="grid sm:grid-cols-2 gap-4">
              {[
                { label: "Type", value: FIRM_TYPE_LABELS[firm.type] || firm.type, icon: Building2 },
                { label: "Email", value: firm.email, icon: Mail },
                { label: "Phone", value: firm.phone, icon: Phone },
                { label: "Website", value: firm.website, icon: Globe },
              ].map((item) => (
                <div key={item.label} className="flex items-start gap-3">
                  <item.icon className="h-4 w-4 mt-1 text-muted-foreground" aria-hidden="true" />
                  <div>
                    <dt className="text-sm text-muted-foreground">{item.label}</dt>
                    <dd className="text-sm text-foreground">{item.value || "Not set"}</dd>
                  </div>
                </div>
              ))}
              {(firm.address_city || firm.address_state) && (
                <div className="flex items-start gap-3 sm:col-span-2">
                  <MapPin className="h-4 w-4 mt-1 text-muted-foreground" aria-hidden="true" />
                  <div>
                    <dt className="text-sm text-muted-foreground">Location</dt>
                    <dd className="text-sm text-foreground">{[firm.address_line1, firm.address_city, firm.address_state, firm.address_zip].filter(Boolean).join(", ")}</dd>
                  </div>
                </div>
              )}
            </dl>
          )}

          {/* Directory listing */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-background">
            <div className="flex items-center gap-3">
              <Globe className="h-5 w-5 text-cg-sage" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-foreground">Directory listing</p>
                <p className="text-sm text-muted-foreground">Whether parents searching for professionals can see your firm</p>
              </div>
            </div>
            <Badge className={`text-xs ${firm.directory_listed ? "bg-cg-sage-subtle text-cg-sage-deep" : "bg-muted text-muted-foreground"}`}>
              {firm.directory_listed ? "Listed" : "Hidden"}
            </Badge>
          </div>

          <Link href="/professional/firm" className="inline-flex items-center gap-1.5 min-h-11 text-sm text-cg-sage hover:text-cg-sage-dark font-medium">
            Open firm management <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Link>
        </CardContent>
      </Card>

      {/* Team Members */}
      <Card className="rounded-2xl border border-border">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base text-foreground">
              Team members{members.length > 0 ? ` · ${members.length}` : ""}
            </CardTitle>
            {teamMax > 0 && (
              <Button
                className="rounded-lg text-sm gap-1.5"
                aria-expanded={showInvite}
                aria-controls="invite-member-form"
                onClick={() => setShowInvite(!showInvite)}
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" /> Invite a team member
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {/* Invite Form */}
          {showInvite && (
            <form
              id="invite-member-form"
              className="p-4 rounded-xl bg-background border border-border mb-4 space-y-3"
              onSubmit={(e) => { e.preventDefault(); handleInvite(); }}
            >
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="invite-email" className="text-sm text-muted-foreground">Colleague&apos;s email</Label>
                  <Input id="invite-email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="colleague@firm.com" className="border-border" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="invite-role" className="text-sm text-muted-foreground">Role</Label>
                  <select id="invite-role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}
                    className={selectClass}>
                    {Object.entries(ROLE_LABELS).filter(([k]) => k !== "owner").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </div>
              {inviteError && (
                <p role="alert" className="text-sm text-cg-error">{inviteError}</p>
              )}
              <div className="flex gap-2">
                <Button type="submit" className="rounded-lg text-sm" disabled={inviting || !inviteEmail}>
                  {inviting ? <Loader2 className="h-4 w-4 animate-spin mr-1" aria-hidden="true" /> : <Mail className="h-4 w-4 mr-1" aria-hidden="true" />}
                  {inviting ? "Sending invitation…" : "Send invitation"}
                </Button>
                <Button type="button" variant="outline" className="rounded-lg text-sm" onClick={() => setShowInvite(false)}>Cancel</Button>
              </div>
            </form>
          )}

          {members.length === 0 ? (
            <div className="py-8 text-center">
              <Users className="h-8 w-8 text-muted-foreground mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">
                {teamMax === 0
                  ? "Team features start on the Firm plan. Team members you invite will appear here."
                  : "No team members yet. People you invite appear here."}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {members.map((m) => (
                <li key={m.id} className="flex items-center justify-between p-3 rounded-xl hover:bg-muted/50 transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-cg-sage-subtle flex items-center justify-center text-xs font-bold text-cg-sage-deep" aria-hidden="true">
                      {(m.first_name?.[0] || "").toUpperCase()}{(m.last_name?.[0] || "").toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{m.first_name} {m.last_name}</p>
                      <p className="text-sm text-muted-foreground">{m.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className={`text-xs ${m.status === "active" ? "bg-cg-sage-subtle text-cg-sage-deep" : m.status === "invited" ? "bg-cg-slate-subtle text-cg-slate" : "bg-muted text-muted-foreground"}`}>
                      {MEMBER_STATUS_LABELS[m.status] || sentenceCase(m.status)}
                    </Badge>
                    <Badge className="text-xs bg-muted text-muted-foreground border-0">
                      {ROLE_LABELS[m.role] || m.role}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ─── Integrations Tab ────────────────────────────────────────────────────────

function IntegrationsTab() {
  const integrations = [
    { name: "MyCase", description: "Sync cases and client data with MyCase", icon: FolderOpen, status: "coming_soon" },
    { name: "Clio", description: "Connect your Clio practice management", icon: FolderOpen, status: "coming_soon" },
    { name: "Google Calendar", description: "Sync events with Google Calendar", icon: Calendar, status: "coming_soon" },
    { name: "Apple Calendar", description: "Sync events with iCal", icon: Calendar, status: "coming_soon" },
  ];

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-xl bg-background border border-border">
        <p className="text-sm text-foreground font-medium">Integrations are not available yet</p>
        <p className="text-sm text-muted-foreground mt-1">The {integrations.length} integrations below are planned. Each one shows a Connect button here once it is ready.</p>
      </div>
      <ul className="grid sm:grid-cols-2 gap-3">
        {integrations.map((int) => (
          <li key={int.name}>
            <Card className="rounded-2xl border border-border h-full">
              <CardContent className="pt-5 pb-4">
                <div className="flex items-start gap-3">
                  <int.icon className="h-5 w-5 mt-0.5 text-muted-foreground" aria-hidden="true" />
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-foreground">{int.name}</h3>
                      <Badge className="bg-muted text-muted-foreground border-0 text-xs">Coming soon</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-1">{int.description}</p>
                  </div>
                </div>
                <Button disabled variant="outline" className="w-full mt-3 rounded-lg text-sm">
                  <Plug className="h-4 w-4 mr-1.5" aria-hidden="true" /> {`Connect ${int.name}`}
                </Button>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── Export ───────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center gap-3 py-20" role="status">
          <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Loading your settings…</p>
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
