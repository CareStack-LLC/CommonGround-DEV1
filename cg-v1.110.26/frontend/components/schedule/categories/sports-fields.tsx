'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SportsCategoryData } from '@/lib/api';

interface SportsFieldsProps {
  data: SportsCategoryData;
  onChange: (data: SportsCategoryData) => void;
}

export default function SportsFields({ data, onChange }: SportsFieldsProps) {
  const updateField = (field: keyof SportsCategoryData, value: string | number) => {
    onChange({ ...data, [field]: value });
  };

  return (
    <div className="space-y-4 p-4 bg-cg-amber-subtle rounded-lg border border-cg-amber-subtle">
      <h4 className="font-medium text-foreground">Sports and activities details</h4>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="activity_name">Activity</Label>
          <select
            id="activity_name"
            value={data.activity_name || ''}
            onChange={(e) => updateField('activity_name', e.target.value)}
            className="w-full min-h-11 mt-1 px-3 py-2 border border-input bg-background rounded-md text-base text-foreground"
          >
            <option value="">Select activity…</option>
            <option value="soccer">Soccer</option>
            <option value="basketball">Basketball</option>
            <option value="baseball">Baseball or softball</option>
            <option value="football">Football</option>
            <option value="swimming">Swimming</option>
            <option value="gymnastics">Gymnastics</option>
            <option value="dance">Dance</option>
            <option value="martial_arts">Martial arts</option>
            <option value="tennis">Tennis</option>
            <option value="music">Music lesson</option>
            <option value="art">Art class</option>
            <option value="scouts">Scouts</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div>
          <Label htmlFor="organization">League or organization</Label>
          <Input
            id="organization"
            value={data.organization || ''}
            onChange={(e) => updateField('organization', e.target.value)}
            placeholder="e.g., AYSO, Little League"
            className="mt-1"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="coach_name">Coach or instructor</Label>
          <Input
            id="coach_name"
            value={data.coach_name || ''}
            onChange={(e) => updateField('coach_name', e.target.value)}
            placeholder="e.g., Coach Smith"
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="coach_contact">Coach contact</Label>
          <Input
            id="coach_contact"
            value={data.coach_contact || ''}
            onChange={(e) => updateField('coach_contact', e.target.value)}
            placeholder="Phone or email"
            className="mt-1"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="venue">Venue or location</Label>
          <Input
            id="venue"
            value={data.venue || ''}
            onChange={(e) => updateField('venue', e.target.value)}
            placeholder="e.g., Central Park Field 3"
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="cost">Cost ($)</Label>
          <Input
            id="cost"
            type="number"
            min="0"
            step="0.01"
            value={data.cost || ''}
            onChange={(e) => updateField('cost', parseFloat(e.target.value) || 0)}
            placeholder="0.00"
            className="mt-1"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="equipment_needed">Equipment needed</Label>
        <Input
          id="equipment_needed"
          value={data.equipment_needed || ''}
          onChange={(e) => updateField('equipment_needed', e.target.value)}
          placeholder="e.g., Cleats, shin guards, water bottle"
          className="mt-1"
        />
      </div>

      <div>
        <Label htmlFor="sports_notes">Additional notes</Label>
        <textarea
          id="sports_notes"
          value={data.notes || ''}
          onChange={(e) => updateField('notes', e.target.value)}
          placeholder="Uniform requirements, arrival time, snack duty…"
          rows={2}
          className="w-full min-h-11 mt-1 px-3 py-2 border border-input bg-background rounded-md text-base text-foreground"
        />
      </div>
    </div>
  );
}
