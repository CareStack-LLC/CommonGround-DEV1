"use client";

import "./globals-professional.css";
import { getAccessToken } from '@/lib/api';
import { useState, useEffect, createContext, useContext } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Briefcase,
  LayoutDashboard,
  FolderOpen,
  Bot,
  LogOut,
  Shield,
  Menu,
  X,
  Bell,
  MessageSquare,
  Users,
  Calendar,
  Settings,
  Building2,
  User,
  UserPlus,
  ChevronDown,
  FileText,
  FileBarChart,
  CreditCard,
  MoreHorizontal,
  HelpCircle,
  Puzzle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// Professional profile types
interface ProfessionalProfile {
  id: string;
  user_id: string;
  professional_type: string;
  license_number?: string;
  license_state?: string;
  license_verified: boolean;
  is_active: boolean;
  user_first_name?: string;
  user_last_name?: string;
  user_email?: string;
  // Additional profile fields
  practice_areas?: string[];
  professional_phone?: string;
  professional_email?: string;
  credentials?: Record<string, unknown>;
  // Profile enhancements
  profile_photo_url?: string;
  headshot_url?: string;
  bio?: string;
  headline?: string;
  video_url?: string;
  languages?: string[];
  hourly_rate?: string;
  years_experience?: number;
  education?: any[];
  awards?: any[];
  consultation_fee?: string;
  accepted_payment_methods?: string[];
  // Subscription & tier gating
  subscription_tier?: string;
  firm_id?: string;
  // Onboarding status
  onboarding_completed?: boolean;
  is_onboarding_complete?: boolean;
}

interface Firm {
  id: string;
  name: string;
  slug: string;
  firm_type: string;
  role: string;
}

interface ProfessionalAuthContextType {
  profile: ProfessionalProfile | null;
  firms: Firm[];
  activeFirm: Firm | null;
  isLoading: boolean;
  token: string | null;
  dashboardData: any | null;
  logout: () => void;
  setActiveFirm: (firm: Firm | null) => void;
  refreshProfile: () => Promise<void>;
  refreshDashboard: () => Promise<void>;
}

const ProfessionalAuthContext = createContext<ProfessionalAuthContextType | null>(null);

export function useProfessionalAuth() {
  const context = useContext(ProfessionalAuthContext);
  if (!context) {
    throw new Error("useProfessionalAuth must be used within ProfessionalPortalLayout");
  }
  return context;
}

// Professional type display info
const PROFESSIONAL_TYPE_INFO: Record<string, { label: string; color: string }> = {
  attorney: { label: "Attorney", color: "bg-cg-sage-subtle text-[#236E59]" },
  paralegal: { label: "Paralegal", color: "bg-blue-100 text-blue-800" },
  mediator: { label: "Mediator", color: "bg-cg-slate-subtle text-cg-slate-dark" },
  parenting_coordinator: { label: "Parenting Coordinator", color: "bg-cg-amber-subtle text-[#8F5E14]" },
  intake_coordinator: { label: "Intake Coordinator", color: "bg-cg-slate-subtle text-cg-slate-dark" },
  practice_admin: { label: "Practice Admin", color: "bg-slate-100 text-slate-800" },
};

export default function ProfessionalPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [profile, setProfile] = useState<ProfessionalProfile | null>(null);
  const [firms, setFirms] = useState<Firm[]>([]);
  const [activeFirm, setActiveFirm] = useState<Firm | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<any | null>(null);

  // Check for auth token from main app
  useEffect(() => {
    const storedToken = getAccessToken();
    if (storedToken) {
      setToken(storedToken);
      fetchProfile(storedToken);
    } else {
      setIsLoading(false);
      // Redirect to login if not authenticated
      if (!pathname.includes("/login") && !pathname.includes("/onboarding")) {
        router.push("/login?redirect=/professional");
      }
    }
  }, [pathname, router]);

  const fetchProfile = async (authToken: string) => {
    try {
      const response = await fetch(`${API_BASE}/api/v1/professional/profile`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      if (response.ok) {
        const data = await response.json();
        setProfile(data);

        // Set Sentry user context for error tracking
        if (typeof window !== 'undefined') {
          try {
            const Sentry = require('@sentry/nextjs');
            Sentry.setUser({
              id: data.user_id,
              email: data.user_email,
            });
            Sentry.setTag('portal', 'professional');
            Sentry.setTag('professional_type', data.professional_type);
            if (data.firm_id) {
              Sentry.setTag('firm_id', data.firm_id);
            }
          } catch (e) {
            // Sentry may not be loaded
          }
        }

        // Check if onboarding is complete — redirect if not
        const onboardingDone = data.onboarding_completed ?? data.is_onboarding_complete ?? true;
        if (!onboardingDone && !pathname.includes("/onboarding")) {
          router.push("/professional/onboarding");
          return;
        }

        // Extract firms from the response
        if (data.firms && Array.isArray(data.firms)) {
          const firmList = data.firms.map((m: any) => ({
            id: m.firm_id,
            name: m.firm_name,
            slug: m.firm_slug,
            firm_type: m.firm_type || "law_firm",
            role: m.role,
          }));
          setFirms(firmList);
          if (firmList.length > 0 && !activeFirm) {
            setActiveFirm(firmList[0]);
          }
        }

        // Fetch dashboard data
        fetchDashboard(authToken);
      } else if (response.status === 404) {
        // No professional profile - redirect to onboarding
        router.push("/professional/onboarding");
      } else if (response.status === 401) {
        // Authentication failed - clear tokens and redirect to login
        console.error("Authentication failed - token may be expired");
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        setToken(null);
        router.push("/login?redirect=/professional");
      } else {
        console.error("Failed to fetch professional profile:", response.status);
      }
    } catch (error) {
      console.error("Error fetching profile:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchDashboard = async (authToken: string) => {
    try {
      const url = activeFirm
        ? `${API_BASE}/api/v1/professional/dashboard?firm_id=${activeFirm.id}`
        : `${API_BASE}/api/v1/professional/dashboard`;

      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      if (response.ok) {
        const data = await response.json();
        setDashboardData(data);
      }
    } catch (error) {
      console.error("Error fetching dashboard:", error);
    }
  };

  const refreshProfile = async () => {
    if (token) {
      await fetchProfile(token);
    }
  };

  const refreshDashboard = async () => {
    if (token) {
      await fetchDashboard(token);
    }
  };

  const logout = () => {
    // Clear Sentry user context
    if (typeof window !== 'undefined') {
      try {
        const Sentry = require('@sentry/nextjs');
        Sentry.setUser(null);
        Sentry.setTag('portal', undefined);
        Sentry.setTag('professional_type', undefined);
        Sentry.setTag('firm_id', undefined);
      } catch (e) {
        // Sentry may not be loaded
      }
    }

    setToken(null);
    setProfile(null);
    setFirms([]);
    setActiveFirm(null);
    setDashboardData(null);
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    router.push("/login");
  };

  const isOnboardingPage = pathname.includes("/onboarding");
  const typeInfo = profile ? PROFESSIONAL_TYPE_INFO[profile.professional_type] : null;
  const displayName = profile
    ? `${profile.user_first_name || ""} ${profile.user_last_name || ""}`.trim() || profile.user_email
    : "";

  // Show loading state
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--portal-primary)]" />
      </div>
    );
  }

  return (
    <ProfessionalAuthContext.Provider
      value={{
        profile,
        firms,
        activeFirm,
        isLoading,
        token,
        dashboardData,
        logout,
        setActiveFirm,
        refreshProfile,
        refreshDashboard,
      }}
    >
      <div className="min-h-screen bg-slate-50 flex flex-col">
        {/* Header - Distinguished Navy/Slate gradient for professional context */}
        <header className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white shadow-xl border-b border-slate-700/50 surface-dark">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <Link href="/professional" className="flex items-center gap-3 group">
                  <svg width="36" height="36" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                      <linearGradient id="pro-bg" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#E8F4F8" />
                        <stop offset="100%" stopColor="var(--border)" />
                      </linearGradient>
                      <linearGradient id="pro-lf" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="var(--cg-sage-light)" />
                        <stop offset="100%" stopColor="var(--cg-sage)" />
                      </linearGradient>
                      <linearGradient id="pro-rf" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="var(--cg-slate-light)" />
                        <stop offset="100%" stopColor="var(--cg-slate)" />
                      </linearGradient>
                    </defs>
                    <rect width="512" height="512" rx="120" fill="url(#pro-bg)" />
                    <circle cx="168" cy="148" r="48" fill="url(#pro-lf)" />
                    <path d="M118 218 Q168 258 218 218" stroke="url(#pro-lf)" strokeWidth="16" strokeLinecap="round" fill="none" />
                    <circle cx="344" cy="148" r="48" fill="url(#pro-rf)" />
                    <path d="M294 218 Q344 258 394 218" stroke="url(#pro-rf)" strokeWidth="16" strokeLinecap="round" fill="none" />
                    <path d="M218 168 Q256 104 294 168" stroke="var(--cg-amber)" strokeWidth="10" strokeLinecap="round" fill="none" opacity="0.95" />
                    <circle cx="256" cy="330" r="38" fill="var(--cg-amber)" />
                    <path d="M218 382 Q256 414 294 382" stroke="var(--cg-amber)" strokeWidth="12" strokeLinecap="round" fill="none" />
                  </svg>
                  <div className="flex items-center gap-2.5">
                    <span className="text-xl tracking-tight" style={{ fontFamily: "'DM Serif Display', Georgia, serif" }}>
                      <span className="font-bold text-white">Common</span><span className="font-normal text-cg-sage">Ground</span>
                    </span>
                    <Badge className="text-[10px] font-semibold bg-[var(--portal-primary)]/20 text-[var(--portal-accent)] border border-[var(--portal-primary)]/30 hover:bg-[var(--portal-primary)]/30">
                      Professional
                    </Badge>
                  </div>
                </Link>
              </div>

              {profile && !isOnboardingPage && (
                <div className="flex items-center gap-5">
                  {/* Firm Selector (if multiple firms) */}
                  {firms.length > 1 && (
                    <div className="hidden sm:flex items-center gap-2 px-3 py-2 bg-slate-700/50 rounded-xl border border-slate-600/50 backdrop-blur-sm">
                      <Building2 className="h-4 w-4 text-slate-400" />
                      <select
                        value={activeFirm?.id || ""}
                        onChange={(e) => {
                          const firm = firms.find((f) => f.id === e.target.value);
                          setActiveFirm(firm || null);
                        }}
                        className="bg-transparent text-sm text-slate-200 border-0 focus:ring-0 cursor-pointer font-medium"
                      >
                        {firms.map((firm) => (
                          <option key={firm.id} value={firm.id} className="bg-slate-800 text-white">
                            {firm.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="text-right hidden sm:block">
                    <div className="font-semibold text-sm text-white">{displayName}</div>
                    {typeInfo && (
                      <div className="text-xs text-slate-400 font-medium">{typeInfo.label}</div>
                    )}
                  </div>
                  <Button
                    onClick={logout}
                    variant="ghost"
                    size="sm"
                    className="text-slate-400 hover:text-white hover:bg-slate-700/50 rounded-lg transition-all duration-200"
                  >
                    <LogOut className="h-4 w-4 sm:mr-2" />
                    <span className="hidden sm:inline">Sign Out</span>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Navigation */}
        {profile && !isOnboardingPage && (
          <ProfessionalNavigation pathname={pathname} dashboardData={dashboardData} activeFirm={activeFirm} />
        )}

        {/* Main Content */}
        <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6">
          {children}
        </main>

        {/* Footer */}
        <footer className="bg-slate-100 border-t border-slate-200 mt-auto">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-sm text-slate-500">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[var(--portal-primary)]" />
                <span className="font-medium">CommonGround Professional Portal</span>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="flex items-center gap-1.5 bg-[var(--portal-primary)]/5 text-[var(--portal-primary)] px-2.5 py-1 rounded-full font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--portal-primary)] animate-pulse" />
                  HIPAA Compliant
                </span>
                <span className="flex items-center gap-1.5 bg-slate-200 text-slate-600 px-2.5 py-1 rounded-full font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                  All actions logged
                </span>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </ProfessionalAuthContext.Provider>
  );
}

// Navigation Component
function ProfessionalNavigation({
  pathname,
  dashboardData,
  activeFirm,
}: {
  pathname: string;
  dashboardData: any;
  activeFirm: any | null;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Calculate combined intake + firm invitations badge
  const intakeAndInvitationsBadge = (() => {
    const pendingIntakes = dashboardData?.pending_intakes || 0;
    const pendingFirmInvitations = dashboardData?.pending_firm_invitations || 0;
    const total = pendingIntakes + pendingFirmInvitations;
    return total > 0 ? total.toString() : undefined;
  })();

  const isFirmOwner = !!(activeFirm && (activeFirm.role === "owner" || activeFirm.role === "admin"));

  // Primary navigation items — evidence-gathering workspace (read-only views + report generation)
  const mainNavItems: { href: string; label: string; icon: React.ReactNode; badge?: string }[] = [
    {
      href: "/professional/dashboard",
      label: "Dashboard",
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      href: "/professional/cases",
      label: "Client Files",
      icon: <Briefcase className="h-4 w-4" />,
      badge: dashboardData?.case_count?.toString(),
    },
    {
      href: "/professional/intake",
      label: "Intake",
      icon: <UserPlus className="h-4 w-4" />,
      badge: intakeAndInvitationsBadge,
    },
    {
      href: "/professional/reports",
      label: "Reports",
      icon: <FileBarChart className="h-4 w-4" />,
    },
    {
      href: "/professional/documents",
      label: "Court Orders",
      icon: <FileText className="h-4 w-4" />,
    },
    {
      href: "/professional/calendar",
      label: "Calendar",
      icon: <Calendar className="h-4 w-4" />,
    },
  ];

  // Secondary items in settings dropdown
  const moreMenuItems: { href: string; label: string; icon: React.ReactNode; badge?: string; dividerAfter?: boolean }[] = [
    {
      href: "/professional/profile",
      label: "Profile & Settings",
      icon: <Settings className="h-4 w-4" />,
    },
    ...(activeFirm ? [{
      href: "/professional/firm",
      label: "Firm Management",
      icon: <Building2 className="h-4 w-4" />,
      dividerAfter: true,
    }] : []),
    {
      href: "/professional/help",
      label: "Help",
      icon: <HelpCircle className="h-4 w-4" />,
    },
  ];

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  return (
    <>
      {/* Desktop Navigation */}
      <nav className="bg-white border-b border-slate-200 shadow-sm hidden md:block">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between">
            <div className="flex gap-0.5">
              {mainNavItems.map((item) => (
                <NavLink
                  key={item.href}
                  href={item.href}
                  current={pathname}
                  icon={item.icon}
                  badge={item.badge}
                >
                  {item.label}
                </NavLink>
              ))}

              {/* Profile link */}
              <NavLink
                href="/professional/profile"
                current={pathname}
                icon={<User className="h-4 w-4" />}
              >
                Profile
              </NavLink>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2.5">
              {dashboardData?.pending_firm_invitations > 0 && (
                <Link href="/professional/intake?tab=invitations">
                  <Badge className="text-xs bg-cg-amber-subtle text-cg-amber-deep border border-cg-amber-tint hover:bg-cg-amber-subtle cursor-pointer transition-colors font-medium">
                    {dashboardData.pending_firm_invitations} case invitation{dashboardData.pending_firm_invitations !== 1 ? "s" : ""}
                  </Badge>
                </Link>
              )}
              {dashboardData?.pending_intakes > 0 && (
                <Badge className="text-xs bg-[var(--portal-primary)]/5 text-[var(--portal-primary)] border border-[var(--portal-primary)]/20 font-medium">
                  {dashboardData.pending_intakes} pending intake{dashboardData.pending_intakes !== 1 ? "s" : ""}
                </Badge>
              )}
              {activeFirm && (
                <Link
                  href="/professional/firm"
                  className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-all"
                  title="Firm Management"
                >
                  <Building2 className="h-4 w-4" />
                </Link>
              )}
              <Link
                href="/professional/settings"
                className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-all"
                title="Settings"
              >
                <Settings className="h-4 w-4" />
              </Link>
              <Link
                href="/professional/help"
                className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-all"
                title="Help & Support"
              >
                <HelpCircle className="h-4 w-4" />
              </Link>
              <Link
                href="/professional/notifications"
                className="relative p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-all"
              >
                <Bell className="h-4 w-4" />
                {dashboardData?.alerts?.length > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 w-4 bg-rose-500 rounded-full text-[10px] text-white flex items-center justify-center font-medium shadow-sm">
                    {dashboardData.alerts.length}
                  </span>
                )}
              </Link>
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile Navigation */}
      <nav className="bg-white border-b border-slate-200 shadow-sm md:hidden">
        <div className="px-4 py-3 flex items-center justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="flex items-center gap-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            <span className="font-medium">Menu</span>
          </Button>

          <span className="text-sm font-semibold text-slate-700">
            {pathname.split("/").pop()?.replace(/-/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()) ||
              "Dashboard"}
          </span>

          <Button variant="ghost" size="sm" className="relative text-slate-500 hover:text-slate-700 hover:bg-slate-100">
            <Bell className="h-4 w-4" />
            {dashboardData?.alerts?.length > 0 && (
              <span className="absolute -top-1 -right-1 h-4 w-4 bg-rose-500 rounded-full text-[10px] text-white flex items-center justify-center font-medium">
                {dashboardData.alerts.length}
              </span>
            )}
          </Button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 space-y-1">
            {/* Main navigation items */}
            {mainNavItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${pathname.startsWith(item.href)
                  ? "bg-[var(--portal-primary)]/5 text-[var(--portal-primary)] border border-[var(--portal-primary)]/20 shadow-sm"
                  : "text-slate-700 hover:bg-white hover:shadow-sm"
                  }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge && (
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-[var(--portal-primary)] text-white rounded-full">
                    {item.badge}
                  </span>
                )}
              </Link>
            ))}

            {/* Divider */}
            <div className="my-3 h-px bg-slate-300" />

            {/* More menu items */}
            <div className="space-y-1">
              <div className="px-3 py-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                More
              </div>
              {moreMenuItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${pathname.startsWith(item.href)
                    ? "bg-[var(--portal-primary)]/5 text-[var(--portal-primary)] border border-[var(--portal-primary)]/20 shadow-sm"
                    : "text-slate-700 hover:bg-white hover:shadow-sm"
                    }`}
                >
                  {item.icon}
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        )}
      </nav>
    </>
  );
}

// Desktop NavLink Component
function NavLink({
  href,
  current,
  icon,
  children,
  badge,
}: {
  href: string;
  current: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  badge?: string;
}) {
  const isActive = current.startsWith(href);

  return (
    <Link
      href={href}
      className={`px-4 py-3 text-sm font-medium border-b-2 flex items-center gap-2 transition-all whitespace-nowrap ${isActive
        ? "border-[var(--portal-primary)] text-[var(--portal-primary)] bg-[var(--portal-primary)]/5"
        : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 hover:border-slate-300"
        }`}
    >
      {icon}
      {children}
      {badge && (
        <span className="ml-1 px-1.5 py-0.5 text-[10px] font-semibold bg-[var(--portal-primary)] text-white rounded-full shadow-sm">
          {badge}
        </span>
      )}
    </Link>
  );
}
