'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ExchangeCategoryData } from '@/lib/api';

interface ExchangeFieldsProps {
  data: ExchangeCategoryData;
  onChange: (data: ExchangeCategoryData) => void;
}

export default function ExchangeFields({ data, onChange }: ExchangeFieldsProps) {
  const updateField = (field: keyof ExchangeCategoryData, value: string) => {
    onChange({ ...data, [field]: value });
  };

  return (
    <div className="space-y-4 p-4 bg-cg-slate-subtle rounded-lg border border-cg-slate-subtle">
      <h4 className="font-medium text-foreground">Handoff details</h4>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="exchange_type">Handoff type</Label>
          <select
            id="exchange_type"
            value={data.exchange_type || ''}
            onChange={(e) => updateField('exchange_type', e.target.value)}
            className="w-full min-h-11 mt-1 px-3 py-2 border border-input bg-background rounded-md text-base text-foreground"
          >
            <option value="">Select type…</option>
            <option value="pickup">Pickup (receiving the children)</option>
            <option value="dropoff">Drop-off (bringing the children)</option>
            <option value="both">Both (pickup and drop-off)</option>
          </select>
        </div>
        <div>
          <Label htmlFor="exchange_location">Handoff location</Label>
          <Input
            id="exchange_location"
            value={data.exchange_location || ''}
            onChange={(e) => updateField('exchange_location', e.target.value)}
            placeholder="e.g., School parking lot, Police station"
            className="mt-1"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="transition_from">Children coming from</Label>
          <Input
            id="transition_from"
            value={data.transition_from || ''}
            onChange={(e) => updateField('transition_from', e.target.value)}
            placeholder="Parent's name"
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="transition_to">Children going to</Label>
          <Input
            id="transition_to"
            value={data.transition_to || ''}
            onChange={(e) => updateField('transition_to', e.target.value)}
            placeholder="Parent's name"
            className="mt-1"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="items_to_bring">Items to bring</Label>
        <Input
          id="items_to_bring"
          value={data.items_to_bring || ''}
          onChange={(e) => updateField('items_to_bring', e.target.value)}
          placeholder="e.g., School backpack, medications, favorite toy"
          className="mt-1"
        />
      </div>

      <div>
        <Label htmlFor="special_instructions">Special instructions</Label>
        <textarea
          id="special_instructions"
          value={data.special_instructions || ''}
          onChange={(e) => updateField('special_instructions', e.target.value)}
          placeholder="Any specific instructions for this handoff…"
          rows={2}
          className="w-full min-h-11 mt-1 px-3 py-2 border border-input bg-background rounded-md text-base text-foreground"
        />
      </div>
    </div>
  );
}
