'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { asText, type SectionProps } from './_section-template';

type ParentInfoSectionProps = SectionProps;

export function ParentInfoSection({ data, onSave, onNext, onPrevious }: ParentInfoSectionProps) {
  const [formData, setFormData] = useState({
    full_name: asText(data.full_name),
    role: asText(data.role),
    address: asText(data.address),
    city: asText(data.city),
    state: asText(data.state),
    zip: asText(data.zip),
    phone: asText(data.phone),
    email: asText(data.email),
    employer: asText(data.employer),
    work_hours: asText(data.work_hours),
  });

  const [isSaving, setIsSaving] = useState(false);

  const handleChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveAndNext = async () => {
    try {
      setIsSaving(true);
      await onSave(formData);
      onNext();
    } catch (err) {
      console.error('Failed to save:', err);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span aria-hidden="true" className="flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 text-primary text-sm font-bold">
            1
          </span>
          Your information
        </CardTitle>
        <CardDescription>
          Let’s start with your basic information. This helps identify you in the agreement.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="md:col-span-2">
            <Label htmlFor="full_name">Full legal name *</Label>
            <Input
              id="full_name"
              value={formData.full_name}
              onChange={(e) => handleChange('full_name', e.target.value)}
              placeholder="John Michael Smith"
              required
            />
          </div>

          <div>
            <Label htmlFor="role">Your role *</Label>
            <select
              id="role"
              value={formData.role}
              onChange={(e) => handleChange('role', e.target.value)}
              className="w-full min-h-11 px-3 py-2 border border-border rounded-md bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              required
            >
              <option value="">Choose your role</option>
              <option value="mother">Mother</option>
              <option value="father">Father</option>
              <option value="parent">Parent</option>
            </select>
          </div>

          <div>
            <Label htmlFor="email">Email address *</Label>
            <Input autoComplete="email"
              id="email"
              type="email"
              value={formData.email}
              onChange={(e) => handleChange('email', e.target.value)}
              placeholder="john.smith@example.com"
              required
            />
          </div>

          <div className="md:col-span-2">
            <Label htmlFor="address">Street address *</Label>
            <Input
              id="address"
              value={formData.address}
              onChange={(e) => handleChange('address', e.target.value)}
              placeholder="123 Main Street, Apt 4B"
              required
            />
          </div>

          <div>
            <Label htmlFor="city">City *</Label>
            <Input
              id="city"
              value={formData.city}
              onChange={(e) => handleChange('city', e.target.value)}
              placeholder="Los Angeles"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="state">State *</Label>
              <Input
                id="state"
                value={formData.state}
                onChange={(e) => handleChange('state', e.target.value)}
                placeholder="CA"
                maxLength={2}
                required
              />
            </div>
            <div>
              <Label htmlFor="zip">ZIP code *</Label>
              <Input
                id="zip"
                value={formData.zip}
                onChange={(e) => handleChange('zip', e.target.value)}
                placeholder="90210"
                maxLength={10}
                required
              />
            </div>
          </div>

          <div>
            <Label htmlFor="phone">Phone number *</Label>
            <Input autoComplete="tel"
              id="phone"
              type="tel"
              value={formData.phone}
              onChange={(e) => handleChange('phone', e.target.value)}
              placeholder="(555) 123-4567"
              required
            />
          </div>

          <div>
            <Label htmlFor="employer">Employer (optional)</Label>
            <Input
              id="employer"
              value={formData.employer}
              onChange={(e) => handleChange('employer', e.target.value)}
              placeholder="ABC Company"
            />
          </div>

          <div className="md:col-span-2">
            <Label htmlFor="work_hours">Typical work hours (optional)</Label>
            <Input
              id="work_hours"
              value={formData.work_hours}
              onChange={(e) => handleChange('work_hours', e.target.value)}
              placeholder="Monday-Friday, 9am-5pm"
              aria-describedby="work_hours_hint"
            />
            <p id="work_hours_hint" className="text-sm text-muted-foreground mt-1">
              Helps determine availability for parenting time
            </p>
          </div>
        </div>

        <div className="bg-muted border border-border rounded-lg p-4">
          <h4 className="text-sm font-medium text-foreground mb-2">Privacy note</h4>
          <p className="text-sm text-muted-foreground">
            This information will be included in your custody agreement and may be shared with the court if needed. All information is stored securely and only accessible to you and the other parent.
          </p>
        </div>

        <div className="flex justify-between items-center pt-4 border-t border-border">
          <Button variant="outline" onClick={onPrevious}>
            <ChevronLeft className="w-4 h-4 mr-2" aria-hidden="true" />
            Previous
          </Button>
          <Button
            onClick={handleSaveAndNext}
            disabled={!formData.full_name || !formData.role || !formData.email || isSaving}
          >
            {isSaving ? 'Saving…' : 'Save and continue'}
            <ChevronRight className="w-4 h-4 ml-2" aria-hidden="true" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
