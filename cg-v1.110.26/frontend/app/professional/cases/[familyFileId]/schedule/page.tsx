"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Calendar,
  ArrowLeft,
  Clock,
  MapPin,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Filter,
  Navigation,
  Camera,
  Shield,
  User,
  ArrowRight,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useProfessionalAuth } from "../../../layout";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface CustodyExchange {
  id: string;
  family_file_id: string;
  exchange_type: string;
  scheduled_date: string;
  scheduled_time: string;
  location_name: string;
  location_address?: string;
  location_lat?: number;
  location_lng?: number;
  pickup_parent_id: string;
  dropoff_parent_id: string;
  pickup_parent_name?: string;
  dropoff_parent_name?: string;
  status: "scheduled" | "completed" | "missed" | "cancelled";
  child_ids?: string[];
  children_names?: string[];
  is_silent_handoff?: boolean;
  grace_period_minutes?: number;
  notes?: string;
  // Check-in data
  pickup_checkin?: CheckInData;
  dropoff_checkin?: CheckInData;
}

interface CheckInData {
  checked_in_at: string;
  latitude?: number;
  longitude?: number;
  distance_from_location?: number;
  is_within_geofence?: boolean;
  photo_url?: string;
  qr_confirmed?: boolean;
}

interface ExchangeStats {
  total: number;
  completed: number;
  missed: number;
  scheduled: number;
  on_time_rate: number;
  geofence_compliance_rate: number;
}

/**
 * Date-only strings ("2026-03-04") parse as UTC midnight, which shows the
 * previous day in US time zones. Parse them as local calendar days instead.
 */
function parseScheduledDate(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(value);
}

const formatFullDate = (value: string) =>
  parseScheduledDate(value).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

// Neutral status colours: a missed handoff is a recorded fact, not a fault.
const STATUS_CONFIG = {
  completed: { color: "bg-cg-sage-subtle text-cg-sage-dark", icon: CheckCircle2, label: "Completed" },
  missed: { color: "bg-slate-100 text-slate-800", icon: XCircle, label: "Missed" },
  scheduled: { color: "bg-cg-slate-subtle text-cg-slate-dark", icon: Clock, label: "Scheduled" },
  cancelled: { color: "bg-slate-100 text-slate-700", icon: AlertCircle, label: "Cancelled" },
};

function StatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[status as keyof typeof STATUS_CONFIG] || STATUS_CONFIG.scheduled;
  const Icon = config.icon;
  return (
    <Badge className={config.color}>
      <Icon className="h-3 w-3 mr-1" aria-hidden="true" />
      {STATUS_CONFIG[status as keyof typeof STATUS_CONFIG]?.label ??
        status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

export default function CaseSchedulePage() {
  const params = useParams();
  const { token } = useProfessionalAuth();
  const familyFileId = params.familyFileId as string;

  const [exchanges, setExchanges] = useState<CustodyExchange[]>([]);
  const [stats, setStats] = useState<ExchangeStats | null>(null);
  // Mirrors `stats` so the fetch only asks the compliance endpoint once, as before.
  const hasStatsRef = useRef(false);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [dateRange, setDateRange] = useState<string>("30");
  const [selectedExchange, setSelectedExchange] = useState<CustodyExchange | null>(null);

  // Loading is derived from which request last finished, so the effect never
  // sets state synchronously.
  const requestKey = `${familyFileId}|${token ?? ""}|${statusFilter}|${dateRange}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = loadedKey !== requestKey;

  const fetchExchanges = useCallback(() => {
    if (!token || !familyFileId) return Promise.resolve();
    const key = `${familyFileId}|${token}|${statusFilter}|${dateRange}`;
    const headers = { Authorization: `Bearer ${token}` };

    return (async () => {
      // Build query params
      const query = new URLSearchParams();
      if (statusFilter !== "all") query.append("status", statusFilter);
      query.append("days", dateRange);

      // Fetch exchanges
      const response = await fetch(
        `${API_BASE}/api/v1/exchanges/case/${familyFileId}/history?${query}`,
        { headers }
      );

      if (response.ok) {
        const data = await response.json();
        setExchanges(data.exchanges || data || []);
        if (data.stats) {
          setStats(data.stats);
          hasStatsRef.current = true;
        }
      }

      // Fetch stats separately if not included. The professional
      // /compliance/exchanges endpoint returns {summary, exchanges, data_gaps,
      // period_days} where the rate fields live under summary.metrics. Flatten
      // to match the ExchangeStats shape this page renders from.
      if (!hasStatsRef.current) {
        const statsResponse = await fetch(
          `${API_BASE}/api/v1/professional/cases/${familyFileId}/compliance/exchanges`,
          { headers }
        );
        if (statsResponse.ok) {
          const statsData = await statsResponse.json();
          const metrics = statsData?.summary?.metrics ?? statsData ?? {};
          setStats({
            total: metrics.total_exchanges ?? metrics.total ?? 0,
            completed: metrics.completed ?? 0,
            missed: metrics.missed ?? 0,
            scheduled: metrics.scheduled ?? 0,
            // Rates are 0-100 on the wire per ADR-001 — convert to the
            // legacy 0-1 the UI's `* 100` expects. Swap to
            // ADR-001-native rendering is a follow-up across this file.
            on_time_rate: (metrics.on_time_rate ?? 0) / 100,
            geofence_compliance_rate:
              (metrics.geofence_compliance_rate ?? 0) / 100,
          });
          hasStatsRef.current = true;
        }
      }
    })()
      .catch((error) => {
        console.error("Error fetching exchanges:", error);
      })
      .then(() => setLoadedKey(key));
  }, [familyFileId, token, statusFilter, dateRange]);

  useEffect(() => {
    fetchExchanges();
  }, [fetchExchanges]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 min-h-[50vh]" role="status">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage-dark" aria-hidden="true" />
        <span className="text-sm text-muted-foreground">Loading handoff history…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Back link */}
      <Link
        href={`/professional/cases/${familyFileId}`}
        className="inline-flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to case file
      </Link>

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Calendar className="h-8 w-8 text-foreground shrink-0" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold text-foreground">Custody schedule</h1>
            <p className="text-muted-foreground">
              Handoff history and check-in records
            </p>
          </div>
        </div>
      </div>

      {/* Stats cards */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <StatCard
            label="Total handoffs"
            value={stats.total}
            icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
            color="slate"
          />
          <StatCard
            label="Completed"
            value={stats.completed}
            icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
            color="sage"
          />
          <StatCard
            label="Missed"
            value={stats.missed}
            icon={<XCircle className="h-5 w-5" aria-hidden="true" />}
            color="neutral"
          />
          <StatCard
            label="On-time rate"
            value={`${Math.round(stats.on_time_rate * 100)}%`}
            icon={<Clock className="h-5 w-5" aria-hidden="true" />}
            color="amber"
          />
        </div>
      )}

      {/* Compliance summary */}
      {stats && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Shield className="h-5 w-5 text-cg-sage" aria-hidden="true" />
              Compliance summary
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                <span className="text-sm text-muted-foreground">Check-ins within the handoff location</span>
                <span className="font-semibold">
                  {Math.round((stats.geofence_compliance_rate || 0) * 100)}%
                </span>
              </div>
              <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                <span className="text-sm text-muted-foreground">
                  Completion rate ({stats.completed} of {stats.total})
                </span>
                <span className="font-semibold">
                  {stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0}%
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="handoff-status-filter" className="text-sm">Status</Label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger id="handoff-status-filter" className="w-[170px]">
              <Filter className="h-4 w-4 mr-2" aria-hidden="true" />
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="missed">Missed</SelectItem>
              <SelectItem value="scheduled">Scheduled</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="handoff-range-filter" className="text-sm">Date range</Label>
          <Select value={dateRange} onValueChange={setDateRange}>
            <SelectTrigger id="handoff-range-filter" className="w-[170px]">
              <Clock className="h-4 w-4 mr-2" aria-hidden="true" />
              <SelectValue placeholder="Date range" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Last 7 days</SelectItem>
              <SelectItem value="30">Last 30 days</SelectItem>
              <SelectItem value="60">Last 60 days</SelectItem>
              <SelectItem value="90">Last 90 days</SelectItem>
              <SelectItem value="365">Last year</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Handoff list */}
      <div className="space-y-4">
        {exchanges.length > 0 ? (
          exchanges.map((exchange) => (
            <ExchangeCard
              key={exchange.id}
              exchange={exchange}
              onViewDetails={() => setSelectedExchange(exchange)}
            />
          ))
        ) : (
          <Card>
            <CardContent className="py-12 text-center">
              <Calendar className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
              <h2 className="font-medium text-foreground mb-2">No handoffs match these filters</h2>
              <p className="text-muted-foreground text-sm mb-5">
                Handoffs recorded in the selected status and date range appear here.
              </p>
              {(statusFilter !== "all" || dateRange !== "365") && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setStatusFilter("all");
                    setDateRange("365");
                  }}
                >
                  Show all handoffs from the last year
                </Button>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Handoff detail dialog */}
      <ExchangeDetailDialog
        exchange={selectedExchange}
        onClose={() => setSelectedExchange(null)}
      />
    </div>
  );
}

// Stat card
function StatCard({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  color: "slate" | "sage" | "neutral" | "amber";
}) {
  const colorClasses = {
    slate: "text-cg-slate",
    sage: "text-cg-sage-dark",
    neutral: "text-slate-600",
    amber: "text-cg-amber-dark",
  };

  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-2xl font-bold mt-1">{value}</p>
          </div>
          <span className={colorClasses[color]}>{icon}</span>
        </div>
      </CardContent>
    </Card>
  );
}

// Handoff card
function ExchangeCard({
  exchange,
  onViewDetails,
}: {
  exchange: CustodyExchange;
  onViewDetails: () => void;
}) {
  const hasGPSEvidence = exchange.pickup_checkin?.latitude || exchange.dropoff_checkin?.latitude;
  const hasPhotoEvidence = exchange.pickup_checkin?.photo_url || exchange.dropoff_checkin?.photo_url;
  const day = parseScheduledDate(exchange.scheduled_date);

  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: date and time */}
          <div className="flex items-start gap-4">
            <div
              className="flex flex-col items-center justify-center w-14 h-14 bg-cg-sage-subtle text-foreground rounded-lg"
              aria-hidden="true"
            >
              <span className="text-xs font-medium">
                {day.toLocaleDateString("en-US", { month: "short" })}
              </span>
              <span className="text-xl font-bold leading-none">{day.getDate()}</span>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <StatusBadge status={exchange.status} />
                {exchange.is_silent_handoff && (
                  <Badge variant="outline" className="text-xs">
                    <Shield className="h-3 w-3 mr-1" aria-hidden="true" />
                    Silent handoff (one-tap GPS check-in)
                  </Badge>
                )}
              </div>
              <p className="font-medium text-foreground">
                {exchange.exchange_type || "Custody handoff"}
              </p>
              <p className="text-sm text-muted-foreground flex items-center gap-1 mt-1">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {formatFullDate(exchange.scheduled_date)}
                  {exchange.scheduled_time ? ` at ${exchange.scheduled_time}` : " · Time not recorded"}
                </span>
              </p>
            </div>
          </div>

          {/* Center: location and participants */}
          <div className="flex-1 lg:px-4">
            <p className="text-sm flex items-center gap-1 text-muted-foreground">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              {exchange.location_name || "Location not recorded"}
            </p>
            <div className="flex items-center gap-4 mt-2 text-sm">
              <span className="flex items-center gap-1">
                <User className="h-3.5 w-3.5 text-cg-slate" aria-hidden="true" />
                {exchange.pickup_parent_name || "Pickup parent"}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-label="to" />
              <span className="flex items-center gap-1">
                <User className="h-3.5 w-3.5 text-cg-sage" aria-hidden="true" />
                {exchange.dropoff_parent_name || "Drop-off parent"}
              </span>
            </div>
            {exchange.children_names && exchange.children_names.length > 0 && (
              <p className="text-xs text-muted-foreground mt-1">
                Children: {exchange.children_names.join(", ")}
              </p>
            )}
          </div>

          {/* Right: record indicators and action */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              {hasGPSEvidence && (
                <Badge variant="outline" className="text-xs bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-tint">
                  <Navigation className="h-3 w-3 mr-1" aria-hidden="true" />
                  GPS
                </Badge>
              )}
              {hasPhotoEvidence && (
                <Badge variant="outline" className="text-xs bg-cg-slate-tint text-cg-slate-dark border-cg-slate-tint">
                  <Camera className="h-3 w-3 mr-1" aria-hidden="true" />
                  Photo
                </Badge>
              )}
              {exchange.pickup_checkin?.qr_confirmed && (
                <Badge variant="outline" className="text-xs bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-tint">
                  <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
                  QR
                </Badge>
              )}
            </div>

            <Button
              variant="outline"
              onClick={onViewDetails}
              aria-label={`View handoff details for ${formatFullDate(exchange.scheduled_date)}`}
            >
              View handoff details
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function CheckInSummary({ checkin }: { checkin: CheckInData }) {
  return (
    <div className="mt-2 space-y-1 text-sm text-foreground">
      <p>
        Checked in:{" "}
        {new Date(checkin.checked_in_at).toLocaleString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })}
      </p>
      {checkin.is_within_geofence !== undefined && (
        <p>
          {checkin.is_within_geofence
            ? "Checked in within the handoff location"
            : `Checked in ${Math.round(checkin.distance_from_location || 0)} m from the handoff location`}
        </p>
      )}
    </div>
  );
}

// Handoff detail dialog
function ExchangeDetailDialog({
  exchange,
  onClose,
}: {
  exchange: CustodyExchange | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={exchange !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        {exchange && (
          <>
            <DialogHeader>
              <DialogTitle>Handoff details</DialogTitle>
              <DialogDescription>
                {formatFullDate(exchange.scheduled_date)}
                {exchange.scheduled_time && ` at ${exchange.scheduled_time}`}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-6">
              {/* Status and type */}
              <div className="flex items-center gap-4">
                <StatusBadge status={exchange.status} />
                {exchange.is_silent_handoff && (
                  <Badge variant="outline">
                    <Shield className="h-3 w-3 mr-1" aria-hidden="true" />
                    Silent handoff (one-tap GPS check-in)
                  </Badge>
                )}
              </div>

              {/* Location */}
              <div>
                <h3 className="text-sm font-medium text-muted-foreground mb-2">Location</h3>
                <div className="flex items-start gap-2">
                  <MapPin className="h-5 w-5 text-muted-foreground mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-medium">{exchange.location_name || "Location not recorded"}</p>
                    {exchange.location_address && (
                      <p className="text-sm text-muted-foreground">{exchange.location_address}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Participants */}
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Pickup parent</h3>
                  <div className="p-3 bg-cg-slate-subtle rounded-lg">
                    <p className="font-medium text-foreground">
                      {exchange.pickup_parent_name || "Not recorded"}
                    </p>
                    {exchange.pickup_checkin ? (
                      <CheckInSummary checkin={exchange.pickup_checkin} />
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">No check-in recorded</p>
                    )}
                  </div>
                </div>
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Drop-off parent</h3>
                  <div className="p-3 bg-cg-sage-subtle rounded-lg">
                    <p className="font-medium text-foreground">
                      {exchange.dropoff_parent_name || "Not recorded"}
                    </p>
                    {exchange.dropoff_checkin ? (
                      <CheckInSummary checkin={exchange.dropoff_checkin} />
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">No check-in recorded</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Check-in photos */}
              {(exchange.pickup_checkin?.photo_url || exchange.dropoff_checkin?.photo_url) && (
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Check-in photos</h3>
                  <div className="grid md:grid-cols-2 gap-4">
                    {exchange.pickup_checkin?.photo_url && (
                      <div>
                        <p className="text-xs text-muted-foreground mb-1">Pickup check-in</p>
                        <img
                          src={exchange.pickup_checkin.photo_url}
                          alt={`Pickup check-in photo, ${formatFullDate(exchange.scheduled_date)}`}
                          className="w-full h-48 object-cover rounded-lg border"
                        />
                      </div>
                    )}
                    {exchange.dropoff_checkin?.photo_url && (
                      <div>
                        <p className="text-xs text-muted-foreground mb-1">Drop-off check-in</p>
                        <img
                          src={exchange.dropoff_checkin.photo_url}
                          alt={`Drop-off check-in photo, ${formatFullDate(exchange.scheduled_date)}`}
                          className="w-full h-48 object-cover rounded-lg border"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Children */}
              {exchange.children_names && exchange.children_names.length > 0 && (
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Children</h3>
                  <div className="flex flex-wrap gap-2">
                    {exchange.children_names.map((name, index) => (
                      <Badge key={index} variant="outline">
                        {name}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {/* Notes */}
              {exchange.notes && (
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Notes</h3>
                  <p className="text-sm bg-muted/50 p-3 rounded-lg">{exchange.notes}</p>
                </div>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
