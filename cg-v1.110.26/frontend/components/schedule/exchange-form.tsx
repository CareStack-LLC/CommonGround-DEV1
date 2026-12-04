'use client';

import { useState, useEffect } from 'react';
import { RefreshCw, MapPin, Clock, Package, FileText, Repeat, Box, CheckCircle, Navigation, Loader2, Lock, Smartphone, BookOpen, Dumbbell, Stethoscope, Guitar, type LucideIcon } from 'lucide-react';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { TierBadge } from '@/components/tier-badge';
import {
  exchangesAPI,
  casesAPI,
  cubbieAPI,
  familyFilesAPI,
  CreateCustodyExchangeRequest,
  ExchangeType,
  RecurrencePattern,
  Child,
  CubbieItem,
  CubbieItemListResponse,
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { trackExchangeScheduled } from '@/lib/analytics';

interface ExchangeFormProps {
  caseId: string;
  agreementId?: string;  // Link exchange to specific SharedCare Agreement
  onClose: () => void;
  onSuccess?: () => void;
  initialDate?: Date;
}

const DAYS_OF_WEEK = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  electronics: Smartphone,
  school: BookOpen,
  sports: Dumbbell,
  medical: Stethoscope,
  musical: Guitar,
  other: Package,
};

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}

// Load children (family file first, then legacy case) and KidsCubbie items.
async function loadExchangeFormData(caseId: string): Promise<{
  children: Child[];
  cubbieItems: { children: CubbieItemListResponse[] };
}> {
  let loadedChildren: Child[] = [];
  try {
    // Try family file API first (schedule page passes family file ID)
    const familyFileChildren = await familyFilesAPI.getChildren(caseId);
    loadedChildren = (familyFileChildren.items || []).map(fc => ({
      id: fc.id,
      first_name: fc.first_name,
      last_name: fc.last_name,
      date_of_birth: fc.date_of_birth,
      gender: fc.gender || '',
    }));
  } catch {
    // Fall back to case API if family file fails
    try {
      const caseData = await casesAPI.get(caseId);
      loadedChildren = caseData.children || [];
    } catch {
      console.log('Could not load children from case or family file');
    }
  }

  let cubbieItems: { children: CubbieItemListResponse[] } = { children: [] };
  try {
    cubbieItems = await cubbieAPI.listForCase(caseId);
  } catch {
    console.log('Could not load cubbie items');
  }
  return { children: loadedChildren, cubbieItems };
}

export default function ExchangeForm({
  caseId,
  onClose,
  onSuccess,
  initialDate,
}: ExchangeFormProps) {
  // Repeating handoffs are part of Plus (auto_scheduling). Silent handoff /
  // GPS check-in is free on every plan and is never gated here.
  const { hasAccess: hasAutoScheduling } = useFeatureGate('auto_scheduling', { familyFileId: caseId });

  const [children, setChildren] = useState<Child[]>([]);
  const [cubbieItems, setCubbieItems] = useState<{ children: CubbieItemListResponse[] }>({ children: [] });
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingItems, setIsLoadingItems] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [formData, setFormData] = useState({
    exchange_type: 'dropoff' as ExchangeType,
    title: '',
    location: '',
    location_notes: '',
    scheduled_time: initialDate ? formatDateTime(initialDate) : '',
    duration_minutes: 15,
    child_ids: [] as string[],
    // Per-child direction for "both" type exchanges
    child_directions: {} as Record<string, 'pickup' | 'dropoff' | 'none'>,
    is_recurring: false,
    recurrence_pattern: 'weekly' as RecurrencePattern,
    recurrence_days: [] as number[],
    recurrence_end_date: '',
    items_to_bring: '',
    special_instructions: '',
    notes_visible_to_coparent: true,
    selected_cubbie_items: [] as string[], // IDs of selected cubbie items
    // Silent Handoff — always enabled for exchanges (GPS check-in is automatic)
    location_lat: null as number | null,
    location_lng: null as number | null,
  });

  const [isGeocodingAddress, setIsGeocodingAddress] = useState(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadExchangeFormData(caseId)
      .then((data) => {
        if (!alive) return;
        setChildren(data.children);
        setCubbieItems(data.cubbieItems);
      })
      .catch((err: unknown) => {
        console.error('Error loading data:', err);
        if (alive) setError(errorText(err, "We couldn't load your children's details. Close this form and try again."));
      })
      .finally(() => {
        if (alive) setIsLoadingItems(false);
      });
    return () => {
      alive = false;
    };
  }, [caseId]);

  const handleGeocodeAddress = async () => {
    if (!formData.location.trim()) {
      setGeocodeError('Enter an address first.');
      return;
    }

    setIsGeocodingAddress(true);
    setGeocodeError(null);

    try {
      const result = await exchangesAPI.geocodeAddress(formData.location);
      setFormData(prev => ({
        ...prev,
        location: result.formatted_address,
        location_lat: result.latitude,
        location_lng: result.longitude,
      }));
    } catch (err: unknown) {
      setGeocodeError(errorText(err, "We couldn't find that address. Check it and try again."));
    } finally {
      setIsGeocodingAddress(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      // Build pickup/dropoff child lists from child_directions
      const pickupChildIds: string[] = [];
      const dropoffChildIds: string[] = [];


      // Validate location is required
      if (!formData.location.trim()) {
        setError('Enter a location for this handoff.');
        setIsLoading(false);
        return;
      }

      for (const [childId, direction] of Object.entries(formData.child_directions)) {
        if (direction === 'pickup') {
          pickupChildIds.push(childId);
        } else if (direction === 'dropoff') {
          dropoffChildIds.push(childId);
        }
      }

      // Validate at least one child is selected
      if (pickupChildIds.length === 0 && dropoffChildIds.length === 0) {
        setError('Choose Drop off or Pick up for at least one child.');
        setIsLoading(false);
        return;
      }

      // Derive exchange_type from selections
      let exchangeType: ExchangeType;
      if (pickupChildIds.length > 0 && dropoffChildIds.length > 0) {
        exchangeType = 'both';
      } else if (pickupChildIds.length > 0) {
        exchangeType = 'pickup';
      } else {
        exchangeType = 'dropoff';
      }

      // Combine all selected child IDs
      const allChildIds = [...new Set([...pickupChildIds, ...dropoffChildIds])];

      // Generate title if not provided
      let title = formData.title;
      if (!title) {
        const typeLabels: Record<ExchangeType, string> = {
          pickup: 'Pickup',
          dropoff: 'Drop-off',
          both: 'Handoff',
        };
        title = typeLabels[exchangeType];
        if (formData.is_recurring) {
          title += ' (Recurring)';
        }
      }

      // Build items_to_bring including selected cubbie items names
      let itemsToBring = formData.items_to_bring;
      if (formData.selected_cubbie_items.length > 0) {
        const selectedItemNames = getAllCubbieItems()
          .filter(item => formData.selected_cubbie_items.includes(item.id))
          .map(item => item.name);
        if (itemsToBring) {
          itemsToBring += ', ' + selectedItemNames.join(', ');
        } else {
          itemsToBring = selectedItemNames.join(', ');
        }
      }

      const exchangeData: CreateCustodyExchangeRequest = {
        case_id: caseId,
        exchange_type: exchangeType,
        title,
        location: formData.location || undefined,
        location_notes: formData.location_notes || undefined,
        scheduled_time: new Date(formData.scheduled_time).toISOString(),
        duration_minutes: formData.duration_minutes,
        child_ids: allChildIds,
        pickup_child_ids: pickupChildIds.length > 0 ? pickupChildIds : undefined,
        dropoff_child_ids: dropoffChildIds.length > 0 ? dropoffChildIds : undefined,
        is_recurring: formData.is_recurring,
        recurrence_pattern: formData.is_recurring ? formData.recurrence_pattern : undefined,
        recurrence_days: formData.is_recurring && formData.recurrence_days.length > 0
          ? formData.recurrence_days
          : undefined,
        recurrence_end_date: formData.is_recurring && formData.recurrence_end_date
          ? new Date(formData.recurrence_end_date).toISOString()
          : undefined,
        items_to_bring: itemsToBring || undefined,
        special_instructions: formData.special_instructions || undefined,
        notes_visible_to_coparent: formData.notes_visible_to_coparent,
        // Silent Handoff — always enabled for exchanges
        silent_handoff_enabled: true,
        location_lat: formData.location_lat || undefined,
        location_lng: formData.location_lng || undefined,
        geofence_radius_meters: 100,
        check_in_window_before_minutes: formData.duration_minutes,
        check_in_window_after_minutes: formData.duration_minutes + 10,
        qr_confirmation_required: false,
      };

      const exchange = await exchangesAPI.create(exchangeData);

      // If cubbie items were selected, add them to the exchange
      if (formData.selected_cubbie_items.length > 0) {
        try {
          await cubbieAPI.addItemsToExchange(exchange.id, {
            cubbie_item_ids: formData.selected_cubbie_items,
            condition_sent: 'good', // Default condition
          });
        } catch (itemErr) {
          console.error('Failed to add items to exchange:', itemErr);
          // Don't fail the whole operation, exchange was created successfully
        }
      }

      trackExchangeScheduled();
      onSuccess?.();
      onClose();
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't schedule this handoff. Check the details and try again."));
      console.error('Error creating exchange:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Get all cubbie items flattened
  const getAllCubbieItems = (): CubbieItem[] => {
    return cubbieItems.children.flatMap(child => child.items);
  };

  const toggleChild = (childId: string) => {
    setFormData(prev => ({
      ...prev,
      child_ids: prev.child_ids.includes(childId)
        ? prev.child_ids.filter(id => id !== childId)
        : [...prev.child_ids, childId],
    }));
  };

  // Set direction for a specific child (used when exchange_type is "both")
  const setChildDirection = (childId: string, direction: 'pickup' | 'dropoff' | 'none') => {
    setFormData(prev => ({
      ...prev,
      child_directions: {
        ...prev.child_directions,
        [childId]: direction,
      },
    }));
  };

  const toggleDay = (day: number) => {
    setFormData(prev => ({
      ...prev,
      recurrence_days: prev.recurrence_days.includes(day)
        ? prev.recurrence_days.filter(d => d !== day)
        : [...prev.recurrence_days, day].sort(),
    }));
  };

  const toggleCubbieItem = (itemId: string) => {
    setFormData(prev => ({
      ...prev,
      selected_cubbie_items: prev.selected_cubbie_items.includes(itemId)
        ? prev.selected_cubbie_items.filter(id => id !== itemId)
        : [...prev.selected_cubbie_items, itemId],
    }));
  };

  // Get items for selected children only (or all if no children selected)
  const getRelevantCubbieItems = (): { child: CubbieItemListResponse; items: CubbieItem[] }[] => {
    // Get IDs of children with a direction selected
    const selectedChildIds = Object.entries(formData.child_directions)
      .filter(([, direction]) => direction === 'pickup' || direction === 'dropoff')
      .map(([id]) => id);

    return cubbieItems.children
      .filter(child => {
        if (selectedChildIds.length === 0) return true;
        return selectedChildIds.includes(child.child_id);
      })
      .map(child => ({
        child,
        items: child.items.filter(item => item.is_active),
      }))
      .filter(group => group.items.length > 0);
  };

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100%-1rem)] max-w-2xl max-h-[95vh] overflow-y-auto bg-card">
        <div>
          {/* Header */}
          <DialogHeader className="mb-6 pr-8 text-left">
            <div className="flex items-center gap-2">
              <RefreshCw className="h-6 w-6 text-cg-sage" aria-hidden="true" />
              <DialogTitle className="text-xl font-bold text-foreground">Schedule a handoff</DialogTitle>
            </div>
            <DialogDescription>
              Set the time and place for a pickup or drop-off. Both parents check in with GPS when they arrive.
            </DialogDescription>
          </DialogHeader>

          {error && (
            <div role="alert" className="mb-4 bg-destructive/10 border border-destructive/30 text-destructive px-4 py-3 rounded">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Children Selection - At the top */}
            {isLoadingItems ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
                <span className="ml-2 text-sm text-muted-foreground">Loading your children…</span>
              </div>
            ) : children.length > 0 ? (
              <fieldset className="p-4 bg-cg-amber-subtle rounded-xl border border-cg-amber/30" aria-labelledby="exchange-children-label" aria-describedby="exchange-children-hint">
                <div className="flex items-center gap-2 mb-3">
                  <RefreshCw className="h-4 w-4 text-cg-amber" aria-hidden="true" />
                  <div>
                    <p id="exchange-children-label" className="text-foreground font-semibold text-sm">Children involved (required)</p>
                    <p id="exchange-children-hint" className="text-sm text-muted-foreground">
                      Choose Drop off or Pick up for each child
                    </p>
                  </div>
                </div>
                <div className="space-y-2">
                  {children.map((child) => (
                    <div key={child.id} className="flex items-center gap-3 p-3 rounded-lg bg-card border border-border">
                      <div className="w-10 h-10 rounded-full bg-cg-sage/20 flex items-center justify-center flex-shrink-0" aria-hidden="true">
                        <span className="text-sm font-bold text-cg-sage">
                          {child.first_name.charAt(0)}
                        </span>
                      </div>
                      <span className="font-medium text-foreground min-w-[60px] truncate">
                        {child.first_name}
                      </span>
                      <div className="flex gap-2 flex-1" role="group" aria-label={`${child.first_name}: drop off or pick up`}>
                        <button
                          type="button"
                          aria-pressed={formData.child_directions[child.id] === 'dropoff'}
                          onClick={() => setChildDirection(child.id, formData.child_directions[child.id] === 'dropoff' ? 'none' : 'dropoff')}
                          className={`min-h-11 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex-1 ${formData.child_directions[child.id] === 'dropoff'
                            ? 'bg-cg-slate text-white'
                            : 'bg-cg-slate-subtle text-cg-slate hover:bg-cg-slate/20 border border-cg-slate/30'
                            }`}
                        >
                          Drop off
                        </button>
                        <button
                          type="button"
                          aria-pressed={formData.child_directions[child.id] === 'pickup'}
                          onClick={() => setChildDirection(child.id, formData.child_directions[child.id] === 'pickup' ? 'none' : 'pickup')}
                          className={`min-h-11 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex-1 ${formData.child_directions[child.id] === 'pickup'
                            ? 'bg-cg-sage text-white'
                            : 'bg-cg-sage-subtle text-cg-sage hover:bg-cg-sage/20 border border-cg-sage/30'
                            }`}
                        >
                          Pick up
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </fieldset>
            ) : (
              <div className="p-4 bg-cg-amber-subtle border border-cg-amber/30 rounded-lg">
                <p className="text-sm text-cg-amber-dark dark:text-cg-amber">
                  No children found yet. Add your children to your family file, then schedule a handoff.
                </p>
              </div>
            )}

            {/* Title (optional) */}
            <div>
              <Label htmlFor="exchange_title" className="text-foreground">Title (optional)</Label>
              <Input
                id="exchange_title"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="e.g., Friday evening handoff"
                aria-describedby="exchange_title_hint"
                className="mt-1"
              />
              <p id="exchange_title_hint" className="text-sm text-muted-foreground mt-1">Leave blank and we&apos;ll name it for you</p>
            </div>

            {/* Date and Time */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="scheduled_time" className="text-foreground">
                  <Clock className="inline h-4 w-4 mr-1" aria-hidden="true" />
                  Date and time (required)
                </Label>
                <Input
                  id="scheduled_time"
                  type="datetime-local"
                  value={formData.scheduled_time}
                  onChange={(e) => setFormData({ ...formData, scheduled_time: e.target.value })}
                  required
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="duration" className="text-foreground">Grace period (minutes)</Label>
                <Input
                  id="duration"
                  type="number"
                  min="5"
                  max="120"
                  value={formData.duration_minutes}
                  onChange={(e) => setFormData({ ...formData, duration_minutes: parseInt(e.target.value) || 15 })}
                  aria-describedby="duration_hint"
                  className="mt-1"
                />
                <p id="duration_hint" className="text-sm text-muted-foreground mt-1.5">
                  How long to wait before a check-in is marked late. After the grace period plus 10 minutes, it&apos;s marked missed.
                </p>
              </div>
            </div>

            {/* Location */}
            <div>
              <Label htmlFor="location" className="text-foreground">
                <MapPin className="inline h-4 w-4 mr-1" aria-hidden="true" />
                Location (required)
              </Label>
              <div className="flex gap-2 mt-1">
                <Input
                  id="location"
                  value={formData.location}
                  onChange={(e) => setFormData({ ...formData, location: e.target.value, location_lat: null, location_lng: null })}
                  placeholder="e.g., School parking lot, Police station"
                  className="flex-1"
                />
              </div>
              {formData.location_lat && formData.location_lng && (
                <p className="text-sm text-cg-sage-dark mt-1">
                  GPS: {formData.location_lat.toFixed(6)}, {formData.location_lng.toFixed(6)}
                </p>
              )}
              {geocodeError && (
                <p role="alert" className="text-sm text-destructive mt-1">{geocodeError}</p>
              )}
              <Label htmlFor="location_notes" className="mt-3 block text-foreground">Location notes (optional)</Label>
              <textarea
                id="location_notes"
                value={formData.location_notes}
                onChange={(e) => setFormData({ ...formData, location_notes: e.target.value })}
                placeholder="e.g., Meet by the main entrance"
                rows={2}
                className="w-full mt-2 px-3 py-2 border border-input rounded-md text-sm bg-background text-foreground placeholder:text-muted-foreground"
              />
            </div>

            {/* GPS Check-in Info */}
            <div className="p-4 bg-cg-sage/10 rounded-lg border border-cg-sage/20">
              <div className="flex items-start gap-2.5">
                <Navigation className="h-4 w-4 text-cg-sage mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-foreground">GPS check-in is on</p>
                  <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                    Each parent checks in with GPS when they arrive within 100 m of the handoff location.
                    The check-in window opens at the scheduled time and uses the grace period above.
                    A check-in after the grace period is marked late, and after another 10 minutes it&apos;s marked missed.
                    Parents can also use the &quot;With me&quot; button to confirm a handoff by hand; those check-ins are recorded without location.
                  </p>
                </div>
              </div>
            </div>

            {/* Recurring */}
            <div className="p-4 bg-secondary/50 rounded-lg border border-border">
              {hasAutoScheduling ? (
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="is_recurring"
                    checked={formData.is_recurring}
                    onChange={(e) => setFormData({ ...formData, is_recurring: e.target.checked })}
                    className="rounded border-input h-5 w-5"
                  />
                  <Label htmlFor="is_recurring" className="cursor-pointer flex items-center gap-1 text-foreground">
                    <Repeat className="h-4 w-4" aria-hidden="true" />
                    Repeat this handoff
                  </Label>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="is_recurring_locked"
                      disabled
                      className="rounded border-input h-5 w-5"
                    />
                    <label htmlFor="is_recurring_locked" className="flex items-center gap-1 text-muted-foreground">
                      <Repeat className="h-4 w-4" aria-hidden="true" />
                      Repeat this handoff (available on Plus)
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <TierBadge tier="plus" size="sm" />
                  </div>
                </div>
              )}

              {hasAutoScheduling && formData.is_recurring && (
                <div className="mt-4 space-y-4 pl-6 border-l-2 border-cg-sage/30">
                  {/* Recurrence Pattern */}
                  <div>
                    <Label htmlFor="recurrence_pattern" className="text-foreground">Repeat</Label>
                    <select
                      id="recurrence_pattern"
                      value={formData.recurrence_pattern}
                      onChange={(e) => setFormData({
                        ...formData,
                        recurrence_pattern: e.target.value as RecurrencePattern
                      })}
                      className="w-full min-h-11 mt-1 px-3 py-2 border border-input rounded-md bg-background text-foreground"
                    >
                      <option value="weekly">Weekly</option>
                      <option value="biweekly">Every 2 weeks</option>
                      <option value="monthly">Monthly</option>
                      <option value="custom">Custom days</option>
                    </select>
                  </div>

                  {/* Days of Week (for weekly/custom) */}
                  {(formData.recurrence_pattern === 'weekly' || formData.recurrence_pattern === 'custom') && (
                    <fieldset>
                      <legend className="text-sm font-medium text-foreground">On these days</legend>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {DAYS_OF_WEEK.map((day) => (
                          <button
                            key={day.value}
                            type="button"
                            aria-pressed={formData.recurrence_days.includes(day.value)}
                            onClick={() => toggleDay(day.value)}
                            className={`min-h-11 min-w-11 px-3 py-1 rounded-full text-sm font-medium transition-colors ${formData.recurrence_days.includes(day.value)
                              ? 'bg-cg-sage text-white'
                              : 'bg-muted text-foreground hover:bg-muted/70'
                              }`}
                          >
                            {day.label}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}

                  {/* End Date */}
                  <div>
                    <Label htmlFor="recurrence_end_date" className="text-foreground">End date (optional)</Label>
                    <Input
                      id="recurrence_end_date"
                      type="date"
                      value={formData.recurrence_end_date}
                      onChange={(e) => setFormData({ ...formData, recurrence_end_date: e.target.value })}
                      aria-describedby="recurrence_end_hint"
                      className="mt-1"
                    />
                    <p id="recurrence_end_hint" className="text-sm text-muted-foreground mt-1">Leave blank for no end date</p>
                  </div>
                </div>
              )}
            </div>

            {/* KidsCubbie Items Selector */}
            {!isLoadingItems && getRelevantCubbieItems().length > 0 && (
              <fieldset className="p-4 bg-cg-sage/10 rounded-lg border border-cg-sage/30" aria-labelledby="exchange-cubbie-label">
                <div className="flex items-center gap-2 mb-3">
                  <Box className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
                  <p id="exchange-cubbie-label" className="text-foreground font-medium text-sm">KidsCubbie items to bring</p>
                </div>
                <p className="text-sm text-muted-foreground mb-3">
                  Choose valuable items that travel with your child at this handoff.
                  Item locations will be automatically updated.
                </p>
                <div className="space-y-4">
                  {getRelevantCubbieItems().map(({ child, items }) => (
                    <div key={child.child_id}>
                      <p className="text-sm font-medium text-foreground mb-2">{child.child_name}&apos;s items</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {items.map((item) => {
                          const isSelected = formData.selected_cubbie_items.includes(item.id);
                          const CategoryIcon = CATEGORY_ICONS[item.category] || Package;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => toggleCubbieItem(item.id)}
                              className={`min-h-11 flex items-center gap-3 p-3 rounded-lg border-2 text-left transition-colors ${isSelected
                                ? 'border-cg-sage bg-cg-sage/20'
                                : 'border-border bg-background hover:border-cg-sage/50'
                                }`}
                            >
                              {isSelected ? (
                                <CheckCircle className="h-5 w-5 text-cg-sage-dark flex-shrink-0" aria-hidden="true" />
                              ) : (
                                <CategoryIcon className="h-5 w-5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-foreground truncate">{item.name}</p>
                                <p className="text-sm text-muted-foreground capitalize">
                                  {item.current_location.replace('_', ' ')}
                                  {item.estimated_value ? ` · $${Number(item.estimated_value).toFixed(2)}` : null}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                {formData.selected_cubbie_items.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-cg-sage/30">
                    <p className="text-sm text-cg-sage-dark dark:text-cg-sage-light">
                      <CheckCircle className="inline h-4 w-4 mr-1" aria-hidden="true" />
                      {formData.selected_cubbie_items.length} item{formData.selected_cubbie_items.length !== 1 ? 's' : ''} will be tracked at this handoff
                    </p>
                  </div>
                )}
              </fieldset>
            )}

            {/* Additional Items (text input for non-cubbie items) */}
            <div>
              <Label htmlFor="items_to_bring" className="text-foreground">
                <Package className="inline h-4 w-4 mr-1" aria-hidden="true" />
                Other items to bring (not in KidsCubbie)
              </Label>
              <Input
                id="items_to_bring"
                value={formData.items_to_bring}
                onChange={(e) => setFormData({ ...formData, items_to_bring: e.target.value })}
                placeholder="e.g., Library books, permission slip"
                aria-describedby="items_to_bring_hint"
                className="mt-1"
              />
              <p id="items_to_bring_hint" className="text-sm text-muted-foreground mt-1">
                For everyday items not tracked in KidsCubbie
              </p>
            </div>

            {/* Special Instructions */}
            <div>
              <Label htmlFor="special_instructions" className="text-foreground">
                <FileText className="inline h-4 w-4 mr-1" aria-hidden="true" />
                Special instructions
              </Label>
              <textarea
                id="special_instructions"
                value={formData.special_instructions}
                onChange={(e) => setFormData({ ...formData, special_instructions: e.target.value })}
                placeholder="Any specific instructions for this handoff…"
                rows={3}
                className="w-full mt-1 px-3 py-2 border border-input rounded-md bg-background text-foreground placeholder:text-muted-foreground"
              />
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="checkbox"
                  id="notes_visible"
                  checked={formData.notes_visible_to_coparent}
                  onChange={(e) => setFormData({ ...formData, notes_visible_to_coparent: e.target.checked })}
                  className="rounded border-input h-5 w-5"
                />
                <Label htmlFor="notes_visible" className="cursor-pointer text-sm text-foreground">
                  Share notes with the other parent
                </Label>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col-reverse sm:flex-row gap-3 pt-4 border-t border-border">
              <Button
                type="button"
                onClick={onClose}
                variant="outline"
                className="sm:flex-shrink-0"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isLoading}
                className="flex-1"
              >
                {isLoading ? 'Scheduling…' : formData.is_recurring ? 'Schedule repeating handoff' : 'Schedule handoff'}
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function formatDateTime(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}
