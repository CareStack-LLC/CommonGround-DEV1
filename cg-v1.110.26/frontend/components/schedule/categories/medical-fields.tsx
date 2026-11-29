'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MedicalCategoryData } from '@/lib/api';

interface MedicalFieldsProps {
  data: MedicalCategoryData;
  onChange: (data: MedicalCategoryData) => void;
}

export default function MedicalFields({ data, onChange }: MedicalFieldsProps) {
  const updateField = (field: keyof MedicalCategoryData, value: string | boolean) => {
    onChange({ ...data, [field]: value });
  };

  return (
    <div className="space-y-4 p-4 bg-cg-slate-subtle rounded-lg border border-cg-slate-subtle">
      <h4 className="font-medium text-foreground">Medical appointment details</h4>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="provider_name">Provider or clinic name</Label>
          <Input
            id="provider_name"
            value={data.provider_name || ''}
            onChange={(e) => updateField('provider_name', e.target.value)}
            placeholder="e.g., Dr. Smith, ABC Pediatrics"
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="provider_specialty">Specialty</Label>
          <select
            id="provider_specialty"
            value={data.provider_specialty || ''}
            onChange={(e) => updateField('provider_specialty', e.target.value)}
            className="w-full min-h-11 mt-1 px-3 py-2 border border-input bg-background rounded-md text-base text-foreground"
          >
            <option value="">Select specialty…</option>
            <option value="pediatrician">Pediatrician</option>
            <option value="dentist">Dentist</option>
            <option value="orthodontist">Orthodontist</option>
            <option value="ophthalmologist">Eye doctor</option>
            <option value="therapist">Therapist or counselor</option>
            <option value="specialist">Specialist</option>
            <option value="urgent_care">Urgent care</option>
            <option value="other">Other</option>
          </select>
        </div>
      </div>

      <div>
        <Label htmlFor="appointment_reason">Reason for visit</Label>
        <select
          id="appointment_reason"
          value={data.appointment_reason || ''}
          onChange={(e) => updateField('appointment_reason', e.target.value)}
          className="w-full min-h-11 mt-1 px-3 py-2 border border-input bg-background rounded-md text-base text-foreground"
        >
          <option value="">Select reason…</option>
          <option value="checkup">Regular check-up</option>
          <option value="vaccination">Vaccination</option>
          <option value="illness">Illness or sick visit</option>
          <option value="follow_up">Follow-up visit</option>
          <option value="dental_cleaning">Dental cleaning</option>
          <option value="eye_exam">Eye exam</option>
          <option value="therapy">Therapy session</option>
          <option value="other">Other</option>
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="address">Clinic address</Label>
          <Input
            id="address"
            value={data.address || ''}
            onChange={(e) => updateField('address', e.target.value)}
            placeholder="123 Medical Center Dr"
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="phone">Phone number</Label>
          <Input autoComplete="tel"
            id="phone"
            type="tel"
            value={data.phone || ''}
            onChange={(e) => updateField('phone', e.target.value)}
            placeholder="(555) 123-4567"
            className="mt-1"
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          id="follow_up_needed"
          checked={data.follow_up_needed || false}
          onChange={(e) => updateField('follow_up_needed', e.target.checked)}
          className="rounded h-5 w-5"
        />
        <Label htmlFor="follow_up_needed" className="cursor-pointer">
          Follow-up appointment needed
        </Label>
      </div>

      <div>
        <Label htmlFor="medical_notes">Additional notes</Label>
        <textarea
          id="medical_notes"
          value={data.notes || ''}
          onChange={(e) => updateField('notes', e.target.value)}
          placeholder="Any special instructions, medications, or information…"
          rows={2}
          className="w-full min-h-11 mt-1 px-3 py-2 border border-input bg-background rounded-md text-base text-foreground"
        />
      </div>
    </div>
  );
}
