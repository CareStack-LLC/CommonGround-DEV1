'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  Phone,
  Video,
  Clock,
  AlertTriangle,
  Shield,
  ChevronDown,
  FileText,
  Download,
  Calendar,
  Filter,
  ChevronLeft,
} from 'lucide-react';
import { circleCallsAPI, CircleCallHistoryItem, CircleCallReport } from '@/lib/api';
import { cn } from '@/lib/utils';

export default function CircleCallsHistoryPage() {
  const params = useParams();
  const router = useRouter();
  const familyFileId = params.id as string;

  const [calls, setCalls] = useState<CircleCallHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCall, setSelectedCall] = useState<string | null>(null);
  const [callReport, setCallReport] = useState<CircleCallReport | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // Filters
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterChild, setFilterChild] = useState<string>('all');
  const [filterContact, setFilterContact] = useState<string>('all');
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    loadCallHistory();
  }, [familyFileId]);

  async function loadCallHistory() {
    try {
      setIsLoading(true);
      const history = await circleCallsAPI.getCallHistory(familyFileId, { limit: 100 });
      setCalls(history);
      setError(null);
    } catch (err) {
      console.error('Failed to load call history:', err);
      setError("We couldn't load call history. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  }

  async function loadCallReport(callId: string) {
    try {
      setLoadingReport(true);
      const report = await circleCallsAPI.getCallReport(callId);
      setCallReport(report);
    } catch (err) {
      console.error('Failed to load call report:', err);
      alert("We couldn't load this call's details. Try again in a moment.");
    } finally {
      setLoadingReport(false);
    }
  }

  function handleCallClick(callId: string) {
    if (selectedCall === callId) {
      setSelectedCall(null);
      setCallReport(null);
    } else {
      setSelectedCall(callId);
      loadCallReport(callId);
    }
  }

  function formatDuration(seconds?: number): string {
    if (!seconds) return 'Not recorded';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s`;
  }

  function formatDate(dateStr: string): string {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function getStatusColor(status: string, hasFlags: boolean): string {
    if (hasFlags) return 'text-cg-amber-dark bg-cg-amber-subtle border-cg-amber-subtle';
    if (status === 'completed') return 'text-cg-sage-dark bg-cg-sage-subtle border-cg-sage-subtle';
    if (status === 'missed') return 'text-muted-foreground bg-muted border-border';
    if (status === 'terminated') return 'text-cg-error-dark bg-cg-error-subtle border-cg-error-subtle';
    return 'text-cg-slate bg-cg-slate-subtle border-cg-slate-subtle';
  }

  // Get unique children and contacts for filters
  const uniqueChildren = Array.from(new Set(calls.map(c => c.child_name)));
  const uniqueContacts = Array.from(new Set(calls.map(c => c.circle_contact_name)));

  // Apply filters
  const filteredCalls = calls.filter(call => {
    if (filterStatus !== 'all' && call.status !== filterStatus) return false;
    if (filterChild !== 'all' && call.child_name !== filterChild) return false;
    if (filterContact !== 'all' && call.circle_contact_name !== filterContact) return false;
    return true;
  });

  // Calculate stats
  const totalCalls = filteredCalls.length;
  const totalDuration = filteredCalls.reduce((sum, call) => sum + (call.duration_seconds || 0), 0);
  const flaggedCalls = filteredCalls.filter(c => c.aria_intervention_count > 0).length;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-4 sm:p-6">
        <div className="max-w-5xl mx-auto">
          <div className="bg-card rounded-2xl border border-border p-8" role="status">
            <span className="sr-only">Loading call history…</span>
            <div className="animate-pulse space-y-4" aria-hidden="true">
              <div className="h-8 bg-muted rounded w-1/4" />
              <div className="h-4 bg-muted rounded w-1/2" />
              <div className="space-y-3 mt-6">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-20 bg-muted rounded-xl" />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background p-4 sm:p-6">
        <div className="max-w-5xl mx-auto">
          <div className="bg-card rounded-2xl border border-border p-8 text-center" role="alert">
            <AlertTriangle className="h-12 w-12 text-cg-error mx-auto mb-4" aria-hidden="true" />
            <h2 className="text-xl font-semibold text-foreground mb-2">Call history didn&apos;t load</h2>
            <p className="text-muted-foreground">{error}</p>
            <button
              type="button"
              onClick={loadCallHistory}
              className="mt-6 min-h-11 px-6 py-2 bg-cg-sage text-white rounded-lg hover:bg-cg-sage-dark"
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="bg-card border-b border-border sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4">
          <button
            type="button"
            onClick={() => router.back()}
            className="min-h-11 text-sm text-muted-foreground hover:text-foreground mb-1 flex items-center gap-1"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Back
          </button>
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
                <Phone className="h-6 w-6 text-cg-slate" aria-hidden="true" />
                Circle call history
              </h1>
              <p className="text-sm text-muted-foreground mt-1">
                {totalCalls} {totalCalls === 1 ? 'call' : 'calls'} • {formatDuration(totalDuration)} total
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              aria-expanded={showFilters}
              className="min-h-11 flex items-center gap-2 px-4 py-2 border border-border rounded-lg hover:bg-muted"
            >
              <Filter className="h-4 w-4" aria-hidden="true" />
              Filters
              {(filterStatus !== 'all' || filterChild !== 'all' || filterContact !== 'all') && (
                <>
                  <span className="w-2 h-2 bg-cg-slate rounded-full" aria-hidden="true" />
                  <span className="sr-only">(filters applied)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
        {/* Filters Panel */}
        {showFilters && (
          <div className="bg-card rounded-xl border border-border p-4 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-foreground">Filters</h2>
              <button
                type="button"
                onClick={() => {
                  setFilterStatus('all');
                  setFilterChild('all');
                  setFilterContact('all');
                }}
                className="min-h-11 px-2 text-sm text-cg-slate hover:text-cg-slate-dark"
              >
                Clear filters
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Status Filter */}
              <div>
                <label htmlFor="filter-status" className="text-sm font-medium text-foreground block mb-2">
                  Status
                </label>
                <select id="filter-status"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-card border border-border rounded-lg focus:ring-2 focus:ring-cg-slate focus:border-transparent"
                >
                  <option value="all">All statuses</option>
                  <option value="completed">Completed</option>
                  <option value="missed">Missed</option>
                  <option value="terminated">Terminated</option>
                </select>
              </div>

              {/* Child Filter */}
              <div>
                <label htmlFor="filter-child" className="text-sm font-medium text-foreground block mb-2">
                  Child
                </label>
                <select id="filter-child"
                  value={filterChild}
                  onChange={(e) => setFilterChild(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-card border border-border rounded-lg focus:ring-2 focus:ring-cg-slate focus:border-transparent"
                >
                  <option value="all">All children</option>
                  {uniqueChildren.map((child) => (
                    <option key={child} value={child}>
                      {child}
                    </option>
                  ))}
                </select>
              </div>

              {/* Contact Filter */}
              <div>
                <label htmlFor="filter-contact" className="text-sm font-medium text-foreground block mb-2">
                  Contact
                </label>
                <select id="filter-contact"
                  value={filterContact}
                  onChange={(e) => setFilterContact(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-card border border-border rounded-lg focus:ring-2 focus:ring-cg-slate focus:border-transparent"
                >
                  <option value="all">All contacts</option>
                  {uniqueContacts.map((contact) => (
                    <option key={contact} value={contact}>
                      {contact}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Safety Notice */}
        {flaggedCalls > 0 && (
          <div className="mb-6 p-4 bg-cg-amber-subtle border border-cg-amber-subtle rounded-xl flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-cg-amber-dark mt-0.5 flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium text-foreground">
                {flaggedCalls} {flaggedCalls === 1 ? 'call has' : 'calls have'} safety notices
              </p>
              <p className="text-sm text-cg-amber-dark mt-1">
                ARIA detected potentially concerning content during {flaggedCalls === 1 ? 'this call' : 'these calls'}.
                Review the details below.
              </p>
            </div>
          </div>
        )}

        {/* Calls List */}
        {filteredCalls.length === 0 ? (
          <div className="bg-card rounded-xl border border-border p-12 text-center">
            <Phone className="h-16 w-16 text-muted-foreground mx-auto mb-4" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-foreground mb-2">
              {calls.length === 0 ? 'No Circle calls yet' : 'No calls match these filters'}
            </h2>
            <p className="text-muted-foreground">
              {calls.length === 0
                ? 'When your children call someone in their Circle, the call shows up here with any safety notes.'
                : 'Change or clear the filters to see more calls.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredCalls.map((call) => (
              <div key={call.id} className="bg-card rounded-xl border border-border overflow-hidden">
                {/* Call Summary */}
                <button
                  type="button"
                  onClick={() => handleCallClick(call.id)}
                  aria-expanded={selectedCall === call.id}
                  className="w-full p-4 hover:bg-muted transition-colors"
                >
                  <div className="flex items-center gap-4">
                    {/* Icon */}
                    <div className="w-12 h-12 flex items-center justify-center flex-shrink-0">
                      {call.call_type === 'video' ? (
                        <Video className="h-6 w-6 text-cg-slate" aria-hidden="true" />
                      ) : (
                        <Phone className="h-6 w-6 text-cg-slate" aria-hidden="true" />
                      )}
                      <span className="sr-only">{call.call_type === 'video' ? 'Video call' : 'Voice call'}</span>
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0 text-left">
                      <div className="flex items-center gap-2 mb-1">
                        <p className="font-semibold text-foreground">
                          {call.circle_contact_name} <span aria-hidden="true">→</span><span className="sr-only">with</span> {call.child_name}
                        </p>
                        {call.aria_intervention_count > 0 && (
                          <div className="flex items-center gap-1 px-2 py-0.5 bg-cg-amber-subtle rounded-full">
                            <Shield className="h-3.5 w-3.5 text-cg-amber-dark" aria-hidden="true" />
                            <span className="text-sm font-medium text-cg-amber-dark">
                              {call.aria_intervention_count} {call.aria_intervention_count === 1 ? 'flag' : 'flags'}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-sm text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          {formatDate(call.initiated_at)}
                        </span>
                        {call.duration_seconds && (
                          <span className="flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatDuration(call.duration_seconds)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Status & Expand */}
                    <div className="flex items-center gap-3">
                      <span className={cn(
                        'px-3 py-1 rounded-full text-sm font-medium border',
                        getStatusColor(call.status, call.aria_intervention_count > 0)
                      )}>
                        {call.aria_terminated_call ? 'Terminated' : call.status === 'completed' ? 'Completed' : call.status}
                      </span>
                      <ChevronDown className={cn(
                        'h-5 w-5 text-muted-foreground transition-transform',
                        selectedCall === call.id && 'rotate-180'
                      )} aria-hidden="true" />
                    </div>
                  </div>
                </button>

                {/* Expanded Details */}
                {selectedCall === call.id && (
                  <div className="border-t border-border p-4 bg-background">
                    {loadingReport ? (
                      <div className="text-center py-8" role="status">
                        <div className="animate-spin w-8 h-8 border-4 border-cg-slate border-t-transparent rounded-full mx-auto" aria-hidden="true" />
                        <p className="text-sm text-muted-foreground mt-3">Loading call details…</p>
                      </div>
                    ) : callReport ? (
                      <div className="space-y-4">
                        {/* Safety Rating */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                          <div className="bg-card rounded-lg p-3 border border-border">
                            <p className="text-sm text-muted-foreground mb-1">Safety rating</p>
                            <p className="text-lg font-semibold text-foreground capitalize">
                              {callReport.safety_rating.replace('_', ' ')}
                            </p>
                          </div>
                          <div className="bg-card rounded-lg p-3 border border-border">
                            <p className="text-sm text-muted-foreground mb-1">Transcript</p>
                            <p className="text-lg font-semibold text-foreground">
                              {callReport.total_transcript_chunks} segments
                            </p>
                          </div>
                          <div className="bg-card rounded-lg p-3 border border-border">
                            <p className="text-sm text-muted-foreground mb-1">Flags</p>
                            <p className="text-lg font-semibold text-foreground">
                              {callReport.flags_count}
                            </p>
                          </div>
                          <div className="bg-card rounded-lg p-3 border border-border">
                            <p className="text-sm text-muted-foreground mb-1">Recording</p>
                            <p className="text-sm font-medium text-cg-slate">
                              {call.has_recording ? 'Available' : 'Processing'}
                            </p>
                          </div>
                        </div>

                        {/* Category Breakdown */}
                        {Object.keys(callReport.category_counts).length > 0 && (
                          <div className="bg-card rounded-lg p-4 border border-border">
                            <h3 className="font-medium text-foreground mb-3 flex items-center gap-2">
                              <Shield className="h-4 w-4 text-cg-amber-dark" aria-hidden="true" />
                              Safety categories
                            </h3>
                            <div className="space-y-2">
                              {Object.entries(callReport.category_counts).map(([category, count]) => (
                                <div key={category} className="flex items-center justify-between">
                                  <span className="text-sm text-muted-foreground capitalize">
                                    {category.replace('_', ' ')}
                                  </span>
                                  <span className="text-sm font-medium text-foreground">
                                    {count} {count === 1 ? 'instance' : 'instances'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Actions */}
                        <div className="flex gap-3">
                          <button
                            type="button"
                            onClick={() => alert('Full call reports are not available yet.')}
                            className="flex-1 min-h-11 flex items-center justify-center gap-2 px-4 py-2 bg-cg-sage text-white rounded-lg hover:bg-cg-sage-dark"
                          >
                            <FileText className="h-4 w-4" aria-hidden="true" />
                            View full report
                          </button>
                          {call.has_recording && (
                            <button
                              type="button"
                              onClick={() => alert('Recording downloads are not available yet.')}
                              className="min-h-11 flex items-center justify-center gap-2 px-4 py-2 border border-border rounded-lg hover:bg-muted"
                            >
                              <Download className="h-4 w-4" aria-hidden="true" />
                              Download recording
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-center text-muted-foreground py-4">No details are available for this call.</p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
