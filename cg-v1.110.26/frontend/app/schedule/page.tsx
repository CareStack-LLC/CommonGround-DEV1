'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { CourtOrderEntryCard } from '@/components/court-order/court-order-entry-card';
import { familyFilesAPI, agreementsAPI, exchangesAPI, FamilyFile, Agreement, EventV2, ExchangeInstanceForCalendar, CustodyExchangeInstance } from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Button } from '@/components/ui/button';
import { Navigation } from '@/components/navigation';
import CalendarView, { CalendarLegend } from '@/components/schedule/calendar-view';
import EventForm from '@/components/schedule/event-form';
import EventDetails from '@/components/schedule/event-details';
import ExchangeForm from '@/components/schedule/exchange-form';
import SilentHandoffCheckIn from '@/components/schedule/silent-handoff-checkin';
import SwapRequestModal from '@/components/schedule/swap-request-modal';
import { ExchangeSummaryCard } from '@/components/schedule/exchange-summary-card';
import {
  Calendar,
  RefreshCw,
  Users,
  FileText,
  Plus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowLeftRight,
  AlertCircle,
} from 'lucide-react';
import { useWebSocket } from '@/contexts/websocket-context';
import GeofenceAlert from '@/components/schedule/geofence-alert';
import CustodyOverrideBanner from '@/components/schedule/custody-override-banner';
import { ScheduleV2Section } from '@/components/schedule-v2/schedule-v2-section';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import type { GeofenceEntryEvent } from '@/lib/websocket';

interface FamilyFileWithAgreements {
  familyFile: FamilyFile;
  agreements: Agreement[];
}

/**
 * Schedule - Shared Calendar & Schedule Coordination
 *
 * Design Philosophy: Clean, organized, clarity-first calendar view
 * - Split view: Month calendar + event management
 * - Custody visualization showing parenting time
 * - Professional, polished interface for busy parents
 */

// Quick Action Card - matches dashboard ActionStreamItem style
function QuickActionCard({
  icon: Icon,
  title,
  description,
  color,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
  title: string;
  description: string;
  color: 'sage' | 'slate';
  onClick: () => void;
}) {
  const iconColor = color === 'sage' ? 'text-[var(--portal-primary)]' : 'text-cg-slate';

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-11 bg-card rounded-2xl border border-border p-4 sm:p-5 flex items-center gap-4 text-left hover:border-[var(--portal-primary)]/40 hover:bg-muted/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)] focus-visible:ring-offset-2 group"
    >
      <Icon className={`w-6 h-6 flex-shrink-0 ${iconColor}`} aria-hidden="true" />
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-foreground">{title}</span>
        <span className="block text-sm text-muted-foreground truncate">{description}</span>
      </span>
      <ChevronRight className="h-5 w-5 text-muted-foreground flex-shrink-0 group-hover:text-[var(--portal-primary)] transition-colors" aria-hidden="true" />
    </button>
  );
}

function ScheduleContent() {
  const router = useRouter();
  const { user } = useAuth();
  const [familyFilesWithAgreements, setFamilyFilesWithAgreements] = useState<FamilyFileWithAgreements[]>([]);
  const [selectedFamilyFile, setSelectedFamilyFile] = useState<FamilyFile | null>(null);
  const [selectedAgreement, setSelectedAgreement] = useState<Agreement | null>(null);
  const [showEventForm, setShowEventForm] = useState(false);
  const [showExchangeForm, setShowExchangeForm] = useState(false);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [eventFormDate, setEventFormDate] = useState<Date | undefined>();
  const [selectedEvent, setSelectedEvent] = useState<EventV2 | null>(null);
  const [calendarKey, setCalendarKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedExchangeInstance, setSelectedExchangeInstance] = useState<CustodyExchangeInstance | null>(null);
  const [geofenceAlert, setGeofenceAlert] = useState<GeofenceEntryEvent | null>(null);
  const { isOn: familyFeatureOn } = useFamilyFeatures(selectedFamilyFile?.id);
  const newScheduleChanges = familyFeatureOn('schedule_v2');

  // WebSocket: Listen for geofence entry events
  const { onGeofenceEntry } = useWebSocket();

  useEffect(() => {
    const unsub = onGeofenceEntry((event: GeofenceEntryEvent) => {
      setGeofenceAlert(event);
    });
    return unsub;
  }, [onGeofenceEntry]);

  // Loading starts true; retries reset loading/error in the click handler.
  const loadFamilyFilesAndAgreements = useCallback(async () => {
    try {

      const familyFilesResponse = await familyFilesAPI.list();
      const familyFiles = familyFilesResponse.items || [];

      // Fetch all agreements in parallel instead of sequential loop
      const agreementResults = await Promise.allSettled(
        familyFiles.map(ff => agreementsAPI.listForFamilyFile(ff.id))
      );

      const filesWithAgreements: FamilyFileWithAgreements[] = familyFiles.map((ff, i) => ({
        familyFile: ff,
        agreements: agreementResults[i].status === 'fulfilled'
          ? (agreementResults[i] as PromiseFulfilledResult<{ items?: Agreement[] }>).value.items || []
          : [],
      }));

      setFamilyFilesWithAgreements(filesWithAgreements);

      if (filesWithAgreements.length > 0) {
        const firstWithAgreements = filesWithAgreements.find(f => f.agreements.length > 0);
        if (firstWithAgreements) {
          setSelectedFamilyFile(firstWithAgreements.familyFile);
          if (firstWithAgreements.agreements.length > 0) {
            // Prefer the active agreement, fall back to first
            const activeAgreement = firstWithAgreements.agreements.find(a => a.status === 'active');
            setSelectedAgreement(activeAgreement || firstWithAgreements.agreements[0]);
          }
        } else {
          setSelectedFamilyFile(filesWithAgreements[0].familyFile);
        }
      }
    } catch (err: unknown) {
      console.error('Failed to load family files:', err);
      setError("We couldn't load your family files. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    // Start the fetch on the next microtask so no state is set during the effect itself.
    Promise.resolve().then(loadFamilyFilesAndAgreements);
  }, [user, loadFamilyFilesAndAgreements]);

  const handleCreateEvent = (date?: Date) => {
    setEventFormDate(date);
    setShowEventForm(true);
  };

  const handleEventCreated = () => {
    setShowEventForm(false);
    setEventFormDate(undefined);
    setCalendarKey(prev => prev + 1);
  };

  const handleExchangeCreated = () => {
    setShowExchangeForm(false);
    setCalendarKey(prev => prev + 1);
  };

  const handleSwapCreated = () => {
    setShowSwapModal(false);
    setCalendarKey(prev => prev + 1);
  };

  const handleEventClick = (event: EventV2) => {
    setSelectedEvent(event);
  };

  const handleRsvpUpdate = () => {
    setCalendarKey(prev => prev + 1);
  };

  const handleExchangeClick = async (exchange: ExchangeInstanceForCalendar) => {
    if (!selectedFamilyFile) return;

    try {
      const exchangeDate = new Date(exchange.scheduled_time);
      const startDate = new Date(exchangeDate);
      startDate.setDate(startDate.getDate() - 1);
      const endDate = new Date(exchangeDate);
      endDate.setDate(endDate.getDate() + 1);

      const instances = await exchangesAPI.getUpcoming(
        selectedFamilyFile.id,
        startDate.toISOString(),
        endDate.toISOString()
      );
      const fullInstance = instances.find(inst => inst.id === exchange.id);

      if (fullInstance) {
        setSelectedExchangeInstance(fullInstance);
      } else {
        console.error('Exchange instance not found:', exchange.id);
      }
    } catch (err: unknown) {
      console.error('Failed to load exchange details:', err);
    }
  };

  const handleCheckInComplete = (updatedInstance: CustodyExchangeInstance) => {
    setSelectedExchangeInstance(updatedInstance);
    setCalendarKey(prev => prev + 1);
  };

  const handleFamilyFileChange = (familyFileId: string) => {
    const item = familyFilesWithAgreements.find(f => f.familyFile.id === familyFileId);
    if (item) {
      setSelectedFamilyFile(item.familyFile);
      if (item.agreements.length > 0) {
        // Prefer the active agreement, fall back to first
        const activeAgreement = item.agreements.find(a => a.status === 'active');
        setSelectedAgreement(activeAgreement || item.agreements[0]);
      } else {
        setSelectedAgreement(null);
      }
      setCalendarKey(prev => prev + 1);
    }
  };

  const handleAgreementChange = (agreementId: string) => {
    const currentData = familyFilesWithAgreements.find(f => f.familyFile.id === selectedFamilyFile?.id);
    const agreement = currentData?.agreements.find(a => a.id === agreementId);
    if (agreement) {
      setSelectedAgreement(agreement);
      setCalendarKey(prev => prev + 1);
    }
  };

  if (!user) {
    router.push('/login');
    return null;
  }

  // Loading State
  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="max-w-3xl mx-auto px-4 py-8 pb-32 lg:pb-8">
          <div className="flex items-center justify-center h-[60vh]">
            <div className="text-center" role="status">
              <div className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" aria-hidden="true" />
              <p className="mt-4 text-muted-foreground font-medium">Loading your schedule…</p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Empty State
  if (!selectedFamilyFile) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="max-w-3xl mx-auto px-4 py-8 pb-32 lg:pb-8">
          <div className="flex items-center justify-center h-[60vh]">
            <div className="text-center max-w-md px-6">
              <Calendar className="w-10 h-10 text-[var(--portal-primary)] mx-auto mb-6" aria-hidden="true" />
              {error ? (
                <>
                  <h1 className="text-2xl font-semibold text-foreground mb-3" style={{ fontFamily: 'var(--font-serif)' }}>
                    Your schedule didn&apos;t load
                  </h1>
                  <p role="alert" className="text-muted-foreground mb-8">{error}</p>
                  <Button type="button" onClick={() => {
                      setIsLoading(true);
                      setError(null);
                      loadFamilyFilesAndAgreements();
                    }}>
                    Try again
                  </Button>
                </>
              ) : (
                <>
                  <h1 className="text-2xl font-semibold text-foreground mb-3" style={{ fontFamily: 'var(--font-serif)' }}>
                    Your schedule
                  </h1>
                  <p className="text-muted-foreground mb-8 max-w-md mx-auto">
                    Parenting time, handoffs and events you share with the other parent will show here. Start by setting up a family file.
                  </p>
                  <Button asChild>
                    <Link href="/family-files">
                      <Users aria-hidden="true" />
                      Go to family files
                    </Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const currentFamilyFileData = familyFilesWithAgreements.find(f => f.familyFile.id === selectedFamilyFile.id);

  return (
    <div className="min-h-screen bg-background pb-32 lg:pb-8">
      <Navigation />

      {/* Geofence Entry Alert */}
      {geofenceAlert && (
        <GeofenceAlert
          event={geofenceAlert}
          onOpenCheckIn={() => {
            // Find and open the exchange check-in
            setGeofenceAlert(null);
            // The user can click on the exchange in calendar to open check-in
          }}
          onDismiss={() => setGeofenceAlert(null)}
        />
      )}

      <main className="max-w-3xl mx-auto px-4 py-6">
        {/* Custody Override Banner */}
        <CustodyOverrideBanner onRefresh={() => setCalendarKey(prev => prev + 1)} />

        {/* Page Header */}
        <div className="mb-6">
          <div className="flex items-center gap-3 mb-2">
            <Link
              href="/dashboard"
              className="flex items-center justify-center w-11 h-11 -ml-2 rounded-xl hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]"
              aria-label="Back to dashboard"
            >
              <ChevronLeft className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </Link>
            <Calendar className="w-6 h-6 text-[var(--portal-primary)]" aria-hidden="true" />
            <h1 className="text-2xl sm:text-3xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
              Schedule
            </h1>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground ml-12 flex-wrap">
            <Users className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            {familyFilesWithAgreements.length > 1 ? (
              <div className="flex items-center gap-2">
                <label htmlFor="schedule-family-file" className="font-medium text-foreground">
                  Family file
                </label>
                <div className="relative">
                  <select
                    id="schedule-family-file"
                    value={selectedFamilyFile.id}
                    onChange={(e) => handleFamilyFileChange(e.target.value)}
                    className="appearance-none min-h-11 bg-card border border-border rounded-lg px-3 py-2 pr-8 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary)]/40 focus:border-[var(--portal-primary)] transition-colors cursor-pointer hover:bg-muted"
                  >
                  {familyFilesWithAgreements.map((item) => (
                    <option key={item.familyFile.id} value={item.familyFile.id}>
                      {item.familyFile.title}
                    </option>
                  ))}
                </select>
                  <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                </div>
              </div>
            ) : (
              <span className="font-medium">{selectedFamilyFile.title}</span>
            )}
            {selectedAgreement && (
              <>
                <span className="text-muted-foreground" aria-hidden="true">·</span>
                <FileText className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                <span className="font-medium">{selectedAgreement.title}</span>
              </>
            )}
          </div>
        </div>

        {/* No active agreement yet: offer court-order import (gated on schedule_v2) */}
        {selectedFamilyFile &&
          !familyFilesWithAgreements
            .find((f) => f.familyFile.id === selectedFamilyFile.id)
            ?.agreements.some((a) => a.status === 'active') && (
            <div className="mb-6">
              <CourtOrderEntryCard familyFileId={selectedFamilyFile.id} compact />
            </div>
          )}

        {/* Exchange Schedule from Agreement */}
        {selectedFamilyFile && (
          <div className="mb-6">
            <ExchangeSummaryCard
              familyFileId={selectedFamilyFile.id}
              agreementId={selectedAgreement?.id}
            />
          </div>
        )}

        {/* Custody tracker, schedule changes, calendar link (feature-flagged per family) */}
        <ScheduleV2Section
          family={selectedFamilyFile}
          meId={user?.id}
          onScheduleChanged={() => setCalendarKey(prev => prev + 1)}
        />

        {/* Quick Actions */}
        <div className="space-y-3 mb-6">
          <QuickActionCard
            icon={Plus}
            title="Add an event"
            description="Put something on the shared calendar"
            color="sage"
            onClick={() => handleCreateEvent()}
          />
          <QuickActionCard
            icon={ArrowLeftRight}
            title="Schedule a handoff"
            description="Plan a pickup or drop-off"
            color="slate"
            onClick={() => setShowExchangeForm(true)}
          />
          {/* With schedule_v2 on, the Schedule changes panel replaces the old swap flow. */}
          {!newScheduleChanges && (
            <QuickActionCard
              icon={RefreshCw}
              title="Request a swap"
              description="Suggest a change to the schedule"
              color="sage"
              onClick={() => setShowSwapModal(true)}
            />
          )}
        </div>

        {error && (
          <div role="alert" className="mb-6 flex items-center gap-3 p-4 bg-destructive/10 border border-destructive/20 rounded-2xl">
            <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-destructive font-medium">{error}</p>
          </div>
        )}

        {/* Calendar key */}
        <div className="mb-6">
          <CalendarLegend />
        </div>

        {/* Calendar */}
        <div className="bg-card rounded-2xl border border-border p-4 sm:p-6">
          <CalendarView
            key={calendarKey}
            caseId={selectedFamilyFile.id}
            agreementId={selectedAgreement?.id}
            onCreateEvent={handleCreateEvent}
            onEventClick={handleEventClick}
            onExchangeClick={handleExchangeClick}
          />
        </div>
      </main>

      {/* Modals */}
      {showEventForm && (
        <EventForm
          caseId={selectedFamilyFile.id}
          agreementId={selectedAgreement?.id}
          onClose={() => {
            setShowEventForm(false);
            setEventFormDate(undefined);
          }}
          onSuccess={handleEventCreated}
          initialDate={eventFormDate}
        />
      )}

      {selectedEvent && (
        <EventDetails
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onRsvpUpdate={handleRsvpUpdate}
          onChanged={handleRsvpUpdate}
        />
      )}

      {showExchangeForm && (
        <ExchangeForm
          caseId={selectedFamilyFile.id}
          agreementId={selectedAgreement?.id}
          onClose={() => setShowExchangeForm(false)}
          onSuccess={handleExchangeCreated}
        />
      )}

      {showSwapModal && !newScheduleChanges && (
        <SwapRequestModal
          caseId={selectedFamilyFile.id}
          onClose={() => setShowSwapModal(false)}
          onSuccess={handleSwapCreated}
        />
      )}

      {selectedExchangeInstance && (
        <SilentHandoffCheckIn
          instance={selectedExchangeInstance}
          familyFileId={selectedFamilyFile?.id}
          onCheckInComplete={handleCheckInComplete}
          onClose={() => setSelectedExchangeInstance(null)}
        />
      )}
    </div>
  );
}

export default function SchedulePage() {
  return (
    <ProtectedRoute>
      <ScheduleContent />
    </ProtectedRoute>
  );
}
