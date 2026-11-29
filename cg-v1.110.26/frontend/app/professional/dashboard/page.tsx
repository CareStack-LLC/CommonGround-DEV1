"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  Briefcase,
  UserPlus,
  MessageSquare,
  Calendar,
  FileBarChart,
  Clock,
  ArrowRight,
  Bell,
  CheckCircle2,
  AlertCircle,
  FileText,
  Scale,
  Users,
} from "lucide-react";
import {
  useProfessionalAuth,
  type ProfessionalDashboardActivity,
  type ProfessionalDashboardEvent,
} from "../layout";

// --- Helpers ---

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function formatDate(): string {
  return new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function relativeTime(ts: string): string {
  const diff = Date.now() - new Date(ts).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days !== 1 ? "s" : ""} ago`;
  return formatFullDate(ts);
}

function formatFullDate(ts: string): string {
  return new Date(ts).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function activityIcon(type: string) {
  switch (type) {
    case "message":
    case "message_received":
      return <MessageSquare className="h-4 w-4 text-cg-slate" aria-hidden="true" />;
    case "exchange":
    case "exchange_completed":
      return <ArrowRight className="h-4 w-4 text-cg-sage" aria-hidden="true" />;
    case "aria_flag":
    case "compliance_change":
      return <AlertCircle className="h-4 w-4 text-cg-amber" aria-hidden="true" />;
    case "document":
    case "intake_completed":
    case "intake_updated":
      return <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
    case "agreement":
    case "agreement_update":
      return <Scale className="h-4 w-4 text-foreground" aria-hidden="true" />;
    case "court_event_created":
      return <Calendar className="h-4 w-4 text-foreground" aria-hidden="true" />;
    default:
      return <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
  }
}

function eventTypeBadge(type: string) {
  const t = (type || "").toLowerCase();
  if (t.includes("court") || t.includes("hearing") || t.includes("trial")) {
    return (
      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-cg-slate-subtle text-cg-slate-dark border border-cg-slate/30">
        Court
      </span>
    );
  }
  if (t.includes("filing") || t.includes("deadline")) {
    return (
      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-cg-amber-subtle text-cg-amber-deep border border-cg-amber-tint">
        Filing
      </span>
    );
  }
  return (
    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-muted text-foreground border border-border">
      Meeting
    </span>
  );
}

// --- Main Page ---

export default function ProfessionalDashboardPage() {
  const { profile, dashboardData, activeFirm, refreshDashboard } =
    useProfessionalAuth();

  useEffect(() => {
    refreshDashboard();
  }, [activeFirm]);

  if (!dashboardData) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]" role="status">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-foreground" aria-hidden="true" />
        <span className="sr-only">Loading your dashboard…</span>
      </div>
    );
  }

  const firstName = profile?.user_first_name || "there";
  const caseCount = dashboardData.case_count || 0;
  const pendingIntakes = dashboardData.pending_intakes || 0;
  const unreadMessages = dashboardData.unread_messages || 0;
  const upcomingEvents: ProfessionalDashboardEvent[] = dashboardData.upcoming_events || [];
  const recentActivity: ProfessionalDashboardActivity[] = dashboardData.recent_activity || [];
  const pendingApprovals = dashboardData.pending_approvals || 0;
  const pendingFirmInvitations = dashboardData.pending_firm_invitations || 0;

  const courtEventCount = upcomingEvents.filter((e) => {
    const t = (e.event_type || "").toLowerCase();
    return (
      t.includes("court") ||
      t.includes("hearing") ||
      t.includes("trial") ||
      t.includes("mediation") ||
      e.is_mandatory
    );
  }).length;

  const pendingActionCount = unreadMessages + pendingIntakes + pendingFirmInvitations;

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">

        {/* ===== Section 1: Header ===== */}
        <div className="rounded-2xl bg-card border border-border p-6 sm:p-8">
          <div>
            <div className="mb-6">
              <h1 className="text-2xl sm:text-3xl font-serif text-foreground">
                {getGreeting()}, {firstName}
              </h1>
              <p className="text-sm text-muted-foreground mt-1">{formatDate()}</p>
            </div>

            <div className="flex flex-wrap gap-6 mb-6">
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold text-foreground">{caseCount}</span>
                <span className="text-sm text-muted-foreground">Active cases</span>
              </div>
              <div className="w-px h-8 bg-border hidden sm:block" aria-hidden="true" />
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold text-foreground">{courtEventCount}</span>
                <span className="text-sm text-muted-foreground">Upcoming court dates</span>
              </div>
              <div className="w-px h-8 bg-border hidden sm:block" aria-hidden="true" />
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold text-foreground">{pendingActionCount}</span>
                <span className="text-sm text-muted-foreground">Pending actions</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <Link
                href="/professional/intake"
                className="inline-flex items-center gap-2 px-4 min-h-11 rounded-xl bg-cg-sage hover:bg-cg-sage-dark text-white text-sm font-semibold transition-colors"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Start an intake
              </Link>
              <Link
                href="/professional/reports/generate"
                className="inline-flex items-center gap-2 px-4 min-h-11 rounded-xl bg-card hover:bg-background text-cg-sage text-sm font-semibold transition-colors border border-border"
              >
                <FileBarChart className="h-4 w-4" aria-hidden="true" />
                Generate a report
              </Link>
              <Link
                href="/professional/cases"
                className="inline-flex items-center gap-2 px-4 min-h-11 rounded-xl bg-card hover:bg-background text-cg-sage text-sm font-semibold transition-colors border border-border"
              >
                <Briefcase className="h-4 w-4" aria-hidden="true" />
                View cases
              </Link>
            </div>
          </div>
        </div>

        {/* ===== Section 2: Stats Grid ===== */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Active Cases */}
          <div className="bg-card rounded-2xl border border-border p-5 flex items-center gap-4">
            <Briefcase className="h-5 w-5 text-cg-sage shrink-0" aria-hidden="true" />
            <div>
              <p className="text-2xl font-bold text-foreground">{caseCount}</p>
              <p className="text-sm text-muted-foreground font-medium">Active cases</p>
            </div>
          </div>

          {/* Pending Intake */}
          <div className="bg-card rounded-2xl border border-border p-5 flex items-center gap-4">
            <UserPlus className="h-5 w-5 text-cg-slate shrink-0" aria-hidden="true" />
            <div>
              <p className="text-2xl font-bold text-foreground">{pendingIntakes}</p>
              <p className="text-sm text-muted-foreground font-medium">Pending intakes</p>
            </div>
          </div>

          {/* Unread Messages */}
          <div className="bg-card rounded-2xl border border-border p-5 flex items-center gap-4">
            <MessageSquare className="h-5 w-5 text-cg-amber-dark shrink-0" aria-hidden="true" />
            <div>
              <p className="text-2xl font-bold text-foreground">{unreadMessages}</p>
              <p className="text-sm text-muted-foreground font-medium">Unread messages</p>
            </div>
          </div>

          {/* Upcoming Deadlines */}
          <div className="bg-card rounded-2xl border border-border p-5 flex items-center gap-4">
            <Calendar className="h-5 w-5 text-muted-foreground shrink-0" aria-hidden="true" />
            <div>
              <p className="text-2xl font-bold text-foreground">{upcomingEvents.length}</p>
              <p className="text-sm text-muted-foreground font-medium">Upcoming deadlines</p>
            </div>
          </div>
        </div>

        {/* ===== Section 3: Two-Column Layout ===== */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">

          {/* Left Column: Recent Activity (3/5 = ~60%) */}
          <div className="lg:col-span-3">
            <div className="bg-card rounded-2xl border border-border p-6">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                  <Clock className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  Recent activity
                </h2>
                <Link
                  href="/professional/cases"
                  className="text-sm font-medium text-cg-slate hover:text-foreground flex items-center gap-1 min-h-11 transition-colors"
                >
                  View all cases
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {recentActivity.length > 0 ? (
                <ul className="divide-y divide-border">
                  {recentActivity.slice(0, 10).map((activity, index) => {
                    const href = activity.family_file_id
                      ? `/professional/cases/${activity.family_file_id}`
                      : "/professional/cases";
                    return (
                      <li key={index}>
                      <Link href={href} className="block">
                        <div className="flex items-start gap-3 py-3 hover:bg-background -mx-3 px-3 rounded-lg transition-colors">
                          <div className="mt-0.5 shrink-0">
                            {activityIcon(activity.activity_type)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-foreground font-medium leading-snug truncate">
                              {activity.title}
                            </p>
                            {activity.case_name && (
                              <p className="text-sm text-muted-foreground mt-0.5 truncate">
                                {activity.case_name}
                              </p>
                            )}
                          </div>
                          {activity.timestamp && (
                            <time
                              dateTime={activity.timestamp}
                              title={formatFullDate(activity.timestamp)}
                              className="text-xs text-muted-foreground shrink-0 mt-0.5 font-medium"
                            >
                              {relativeTime(activity.timestamp)}
                            </time>
                          )}
                        </div>
                      </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="text-center py-12">
                  <Clock className="h-10 w-10 mx-auto mb-3 text-muted-foreground" aria-hidden="true" />
                  <p className="text-sm text-muted-foreground">
                    No recent activity. Messages, handoffs and documents from your cases will appear here.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Column (2/5 = ~40%) */}
          <div className="lg:col-span-2 space-y-6">

            {/* Upcoming Deadlines */}
            <div className="bg-card rounded-2xl border border-border p-6">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  Upcoming deadlines
                </h2>
                <Link
                  href="/professional/calendar"
                  className="text-sm font-medium text-cg-slate hover:text-foreground flex items-center gap-1 min-h-11 transition-colors"
                >
                  Open calendar
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {upcomingEvents.length > 0 ? (
                <div className="space-y-3">
                  {upcomingEvents.slice(0, 7).map((event, index) => {
                    const eventDate = event.date || event.event_date;
                    return (
                    <div
                      key={index}
                      className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-0"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground truncate">
                          {event.title || event.event_title || "Event"}
                        </p>
                        <p className="text-sm text-muted-foreground mt-0.5">
                          {eventDate ? formatFullDate(eventDate) : ""}
                        </p>
                      </div>
                      {eventTypeBadge(event.event_type || "")}
                    </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8">
                  <Calendar className="h-8 w-8 mx-auto mb-2 text-muted-foreground" aria-hidden="true" />
                  <p className="text-sm text-muted-foreground">
                    No upcoming deadlines. Hearings, filings and meetings you add to the calendar will appear here.
                  </p>
                </div>
              )}
            </div>

            {/* Pending Actions */}
            <div className="bg-card rounded-2xl border border-border p-6">
              <h2 className="text-lg font-semibold text-foreground flex items-center gap-2 mb-5">
                <Bell className="h-5 w-5 text-cg-amber" aria-hidden="true" />
                Pending actions
              </h2>

              <div className="space-y-1">
                {unreadMessages > 0 && (
                  <Link href="/professional/messages?filter=unread">
                    <div className="flex items-center justify-between min-h-11 py-3 px-3 -mx-3 rounded-lg hover:bg-background transition-colors">
                      <div className="flex items-center gap-3">
                        <MessageSquare className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                        <span className="text-sm text-foreground font-medium">Unread messages</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold bg-cg-amber-subtle text-cg-amber-deep px-2 py-0.5 rounded-full">
                          {unreadMessages}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      </div>
                    </div>
                  </Link>
                )}

                {pendingIntakes > 0 && (
                  <Link href="/professional/intake?tab=aria&status=pending">
                    <div className="flex items-center justify-between min-h-11 py-3 px-3 -mx-3 rounded-lg hover:bg-background transition-colors">
                      <div className="flex items-center gap-3">
                        <UserPlus className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                        <span className="text-sm text-foreground font-medium">Pending intakes</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold bg-cg-slate-subtle text-cg-slate-dark px-2 py-0.5 rounded-full">
                          {pendingIntakes}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      </div>
                    </div>
                  </Link>
                )}

                {pendingFirmInvitations > 0 && (
                  <Link href="/professional/intake?tab=invitations">
                    <div className="flex items-center justify-between min-h-11 py-3 px-3 -mx-3 rounded-lg hover:bg-background transition-colors">
                      <div className="flex items-center gap-3">
                        <Users className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        <span className="text-sm text-foreground font-medium">Case invitations</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold bg-cg-sage-subtle text-cg-sage-dark px-2 py-0.5 rounded-full">
                          {pendingFirmInvitations}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      </div>
                    </div>
                  </Link>
                )}

                {pendingApprovals > 0 && (
                  <Link href="/professional/cases">
                    <div className="flex items-center justify-between min-h-11 py-3 px-3 -mx-3 rounded-lg hover:bg-background transition-colors">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <span className="text-sm text-foreground font-medium">Pending approvals</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold bg-muted text-foreground px-2 py-0.5 rounded-full">
                          {pendingApprovals}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      </div>
                    </div>
                  </Link>
                )}

                {pendingActionCount === 0 && pendingApprovals === 0 && (
                  <div className="text-center py-6">
                    <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-cg-sage" aria-hidden="true" />
                    <p className="text-sm text-muted-foreground">
                      No pending actions. Unread messages, intakes and case invitations will appear here.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
