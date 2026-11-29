"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Users,
  Gavel,
  CheckCircle,
  AlertCircle,
  Scale,
  Plus,
  Filter,
} from "lucide-react";
import { useCourtAuth } from "../layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { getCourtAuthToken } from "@/lib/court-api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface CourtHearing {
  id: string;
  case_id: string;
  case_name?: string;
  hearing_type: string;
  scheduled_date: string;
  scheduled_time?: string;
  department?: string;
  room?: string;
  judge_name?: string;
  outcome?: string;
  petitioner_attended?: boolean;
  respondent_attended?: boolean;
  notes?: string;
}

const HEARING_TYPES: Record<string, { label: string; color: string; icon: typeof Gavel }> = {
  rfo_hearing: { label: "RFO Hearing", color: "bg-cg-slate-subtle text-cg-slate-dark", icon: Gavel },
  status_conference: { label: "Status Conference", color: "bg-cg-slate-subtle text-cg-slate-dark", icon: Users },
  trial: { label: "Trial", color: "bg-cg-error-subtle text-cg-error-dark", icon: Scale },
  settlement_conference: { label: "Settlement Conference", color: "bg-cg-sage-subtle text-cg-sage-dark", icon: Users },
  mediation: { label: "Mediation", color: "bg-cg-amber-subtle text-cg-amber-dark", icon: Users },
  other: { label: "Other Hearing", color: "bg-muted text-foreground", icon: CalendarIcon },
};

export default function CourtCalendarPage() {
  const router = useRouter();
  const { professional, token, isLoading } = useCourtAuth();

  const [hearings, setHearings] = useState<CourtHearing[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<"month" | "week" | "list">("list");

  useEffect(() => {
    if (!isLoading && !professional) {
      router.push("/court-portal/login");
    }
  }, [professional, isLoading, router]);

  const loadHearings = async () => {
    try {

      const authToken = token || getCourtAuthToken();
      const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};

      // Fetch hearings for current month
      const startDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
      const endDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0);

      const response = await fetch(
        `${API_BASE}/court/hearings?start_date=${startDate.toISOString().split("T")[0]}&end_date=${endDate.toISOString().split("T")[0]}`,
        { headers }
      );

      if (response.ok) {
        const data = await response.json();
        setHearings(data || []);
      } else {
        setHearings([]);
      }
    } catch (err) {
      console.error("Failed to load hearings:", err);
      setError("We couldn't load court hearings. Try again.");
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    if (professional) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; the loader only sets state after its first await
      loadHearings();
    }
  }, [professional, currentDate]);

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  };

  const formatTime = (timeString?: string) => {
    if (!timeString) return "";
    const [hours, minutes] = timeString.split(":");
    const hour = parseInt(hours);
    const ampm = hour >= 12 ? "PM" : "AM";
    const hour12 = hour % 12 || 12;
    return `${hour12}:${minutes} ${ampm}`;
  };

  const navigateMonth = (direction: number) => {
    setIsLoadingData(true);
    setError(null);
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + direction, 1));
  };

  const goToToday = () => {
    setIsLoadingData(true);
    setError(null);
    setCurrentDate(new Date());
  };

  // Group hearings by date
  const hearingsByDate = hearings.reduce((acc, hearing) => {
    const date = hearing.scheduled_date;
    if (!acc[date]) acc[date] = [];
    acc[date].push(hearing);
    return acc;
  }, {} as Record<string, CourtHearing[]>);

  // Get upcoming hearings (next 7 days)
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const nextWeek = new Date(today);
  nextWeek.setDate(nextWeek.getDate() + 7);

  const upcomingHearings = hearings.filter((h) => {
    const hearingDate = new Date(h.scheduled_date);
    return hearingDate >= today && hearingDate <= nextWeek && !h.outcome;
  });

  // Get today's hearings
  const todaysHearings = hearings.filter((h) => {
    const hearingDate = new Date(h.scheduled_date);
    hearingDate.setHours(0, 0, 0, 0);
    return hearingDate.getTime() === today.getTime();
  });

  if (isLoading || !professional) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-cg-slate border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <CalendarIcon className="h-6 w-6 text-cg-slate" aria-hidden="true" />
            Court Calendar
          </h1>
          <p className="text-muted-foreground">
            Manage hearings and court events across all cases
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={goToToday}>
            Today
          </Button>
        </div>
      </div>

      {/* Error Display */}
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Quick Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="bg-cg-slate-subtle border-cg-slate-subtle">
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-cg-slate font-medium">Today</p>
                <p className="text-2xl font-bold text-cg-slate-dark">{todaysHearings.length}</p>
                <p className="text-xs text-cg-slate">
                  {todaysHearings.length === 1 ? "hearing" : "hearings"}
                </p>
              </div>
              <CalendarIcon className="h-8 w-8 text-cg-slate-light" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-cg-amber-subtle border-cg-amber-subtle">
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-cg-amber-dark font-medium">Next 7 Days</p>
                <p className="text-2xl font-bold text-cg-amber-dark">{upcomingHearings.length}</p>
                <p className="text-xs text-cg-amber">upcoming</p>
              </div>
              <Clock className="h-8 w-8 text-cg-amber" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-cg-sage-subtle border-cg-sage-subtle">
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-cg-sage-dark font-medium">This Month</p>
                <p className="text-2xl font-bold text-cg-sage-dark">{hearings.length}</p>
                <p className="text-xs text-cg-sage">total scheduled</p>
              </div>
              <Gavel className="h-8 w-8 text-cg-sage-light" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Month Navigation */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="sm" onClick={() => navigateMonth(-1)}>
              <ChevronLeft className="h-4 w-4 mr-1" aria-hidden="true" />
              Previous
            </Button>
            <h2 className="text-lg font-semibold">
              {currentDate.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
            </h2>
            <Button variant="ghost" size="sm" onClick={() => navigateMonth(1)}>
              Next
              <ChevronRight className="h-4 w-4 ml-1" aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Today's Hearings */}
      {todaysHearings.length > 0 && (
        <Card className="border-cg-slate-subtle bg-cg-slate-subtle/30">
          <CardHeader>
            <CardTitle className="text-foreground flex items-center gap-2">
              <CalendarIcon className="h-5 w-5" aria-hidden="true" />
              Today&apos;s Hearings
            </CardTitle>
            <CardDescription className="text-cg-slate">
              {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {todaysHearings.map((hearing) => (
                <HearingCard key={hearing.id} hearing={hearing} />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Loading State */}
      {isLoadingData && (
        <Card>
          <CardContent className="py-12">
            <div className="text-center">
              <div className="animate-spin rounded-full h-10 w-10 border-2 border-cg-slate border-t-transparent mx-auto" />
              <p className="mt-4 text-muted-foreground">Loading calendar...</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Hearings List */}
      {!isLoadingData && (
        <Card>
          <CardHeader>
            <CardTitle>All Hearings This Month</CardTitle>
            <CardDescription>
              {hearings.length} hearing{hearings.length !== 1 ? "s" : ""} scheduled
            </CardDescription>
          </CardHeader>
          <CardContent>
            {hearings.length === 0 ? (
              <div className="text-center py-8">
                <CalendarIcon className="h-12 w-12 mx-auto text-gray-300 mb-4" aria-hidden="true" />
                <p className="text-muted-foreground">No hearings scheduled for this month</p>
              </div>
            ) : (
              <div className="space-y-4">
                {Object.entries(hearingsByDate)
                  .sort(([a], [b]) => new Date(a).getTime() - new Date(b).getTime())
                  .map(([date, dateHearings]) => (
                    <div key={date}>
                      <h3 className="text-sm font-semibold text-muted-foreground mb-2">
                        {formatDate(date)}
                      </h3>
                      <div className="space-y-2">
                        {dateHearings.map((hearing) => (
                          <HearingCard key={hearing.id} hearing={hearing} />
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function HearingCard({ hearing }: { hearing: CourtHearing }) {
  const typeInfo = HEARING_TYPES[hearing.hearing_type] || HEARING_TYPES.other;
  const TypeIcon = typeInfo.icon;

  const formatTime = (timeString?: string) => {
    if (!timeString) return "";
    const [hours, minutes] = timeString.split(":");
    const hour = parseInt(hours);
    const ampm = hour >= 12 ? "PM" : "AM";
    const hour12 = hour % 12 || 12;
    return `${hour12}:${minutes} ${ampm}`;
  };

  return (
    <Link
      href={`/court-portal/cases/${hearing.case_id}/events`}
      className="flex items-center justify-between p-4 bg-white rounded-lg border hover:shadow-md transition-shadow group"
    >
      <div className="flex items-center gap-4">
        <div className={`h-12 w-12 rounded-lg flex items-center justify-center ${typeInfo.color}`}>
          <TypeIcon className="h-6 w-6" aria-hidden="true" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <p className="font-medium text-foreground">{typeInfo.label}</p>
            {hearing.outcome ? (
              <Badge variant="success" className="text-xs">
                <CheckCircle className="h-3 w-3 mr-1" aria-hidden="true" />
                Completed
              </Badge>
            ) : (
              <Badge variant="secondary" className="text-xs">
                Scheduled
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {hearing.case_name || `Case ${hearing.case_id.slice(0, 8)}...`}
          </p>
          <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
            {hearing.scheduled_time && (
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {formatTime(hearing.scheduled_time)}
              </span>
            )}
            {hearing.department && (
              <span className="flex items-center gap-1">
                <MapPin className="h-3 w-3" aria-hidden="true" />
                Dept. {hearing.department}
                {hearing.room && `, Room ${hearing.room}`}
              </span>
            )}
            {hearing.judge_name && (
              <span className="flex items-center gap-1">
                <Gavel className="h-3 w-3" aria-hidden="true" />
                {hearing.judge_name}
              </span>
            )}
          </div>
        </div>
      </div>
      <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
