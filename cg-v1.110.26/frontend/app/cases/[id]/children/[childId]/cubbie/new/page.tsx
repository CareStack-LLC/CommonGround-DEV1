'use client';

import { useEffect, useState, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Camera } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cubbieAPI, childrenAPI, ChildProfile, ItemCategory, ItemLocation } from '@/lib/api';

const CATEGORIES: { value: ItemCategory; label: string }[] = [
  { value: 'electronics', label: 'Electronics (gaming devices, tablets, phones)' },
  { value: 'school', label: 'School (laptops, supplies, uniforms)' },
  { value: 'sports', label: 'Sports (equipment, gear)' },
  { value: 'medical', label: 'Medical (glasses, hearing aids, devices)' },
  { value: 'musical', label: 'Musical (instruments)' },
  { value: 'other', label: 'Other' },
];

const LOCATIONS: { value: ItemLocation; label: string }[] = [
  { value: 'parent_a', label: "At Parent A's home" },
  { value: 'parent_b', label: "At Parent B's home" },
  { value: 'child_traveling', label: 'Traveling with child' },
];

export default function NewCubbieItemPage() {
  const params = useParams();
  const router = useRouter();
  const caseId = params.id as string;
  const childId = params.childId as string;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [child, setChild] = useState<ChildProfile | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    category: 'electronics' as ItemCategory,
    estimated_value: '',
    purchase_date: '',
    serial_number: '',
    notes: '',
    current_location: 'parent_a' as ItemLocation,
  });

  const loadChild = async () => {
    try {
      setLoading(true);
      const childData = await childrenAPI.get(childId);
      setChild(childData);
    } catch (err: unknown) {
      console.error('Failed to load child:', err);
      setError("We couldn't load this child's details. You can still add the item, or go back and try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const run = async () => {
      await loadChild();
    };
    void run();
  }, [childId]);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setPhotoFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoPreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const removePhoto = () => {
    setPhotoFile(null);
    setPhotoPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      // Create the item first
      const newItem = await cubbieAPI.createItem({
        child_id: childId,
        name: formData.name,
        description: formData.description || undefined,
        category: formData.category,
        estimated_value: formData.estimated_value ? parseFloat(formData.estimated_value) : undefined,
        purchase_date: formData.purchase_date || undefined,
        serial_number: formData.serial_number || undefined,
        notes: formData.notes || undefined,
        current_location: formData.current_location,
      });

      // If there's a photo, upload it
      if (photoFile && newItem.id) {
        try {
          await cubbieAPI.uploadItemPhoto(newItem.id, photoFile);
        } catch (photoErr) {
          console.error('Failed to upload photo:', photoErr);
          // Continue anyway - item was created
        }
      }

      router.push(`/cases/${caseId}/children/${childId}/cubbie`);
    } catch (err: unknown) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't add this item. Check your connection and try again."
      );
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto py-8 max-w-2xl">
        <div className="flex flex-col items-center justify-center gap-3 min-h-[400px]" role="status">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage" aria-hidden="true" />
          <p className="text-muted-foreground">Loading the cubbie…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8 max-w-2xl">
      {/* Back Button */}
      <div className="mb-6">
        <Link
          href={`/cases/${caseId}/children/${childId}/cubbie`}
          className={buttonVariants({ variant: 'ghost' })}
        >
          <span aria-hidden="true">←</span> Back to {child?.first_name}&apos;s cubbie
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Add an item to {child?.first_name}&apos;s cubbie</CardTitle>
          <CardDescription>
            Register a high-value item that travels with {child?.first_name}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Photo Upload */}
            <div className="space-y-2">
              <p className="text-sm font-medium" id="item-photo-label">Item photo</p>
              <div className="flex items-start gap-4">
                <button
                  type="button"
                  aria-labelledby="item-photo-label"
                  aria-describedby="item-photo-hint"
                  className="w-32 h-32 bg-muted rounded-lg flex items-center justify-center overflow-hidden cursor-pointer border-2 border-dashed border-border hover:border-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {photoPreview ? (
                    <img
                      src={photoPreview}
                      alt="Selected item"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-center p-2">
                      <Camera className="h-7 w-7 mx-auto text-muted-foreground" aria-hidden="true" />
                      <span className="block text-sm text-muted-foreground">Add photo</span>
                    </span>
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="hidden"
                  aria-label="Item photo"
                  tabIndex={-1}
                />
                {photoPreview && (
                  <Button type="button" variant="outline" size="sm" onClick={removePhoto}>
                    Remove photo
                  </Button>
                )}
              </div>
              <p className="text-sm text-muted-foreground" id="item-photo-hint">
                A photo helps if the item is ever lost or damaged
              </p>
            </div>

            {/* Item name */}
            <div className="space-y-2">
              <Label htmlFor="name">Item name *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Nintendo Switch, school laptop"
                required
              />
            </div>

            {/* Category */}
            <div className="space-y-2">
              <Label htmlFor="category">Category *</Label>
              <select
                id="category"
                value={formData.category}
                onChange={(e) =>
                  setFormData({ ...formData, category: e.target.value as ItemCategory })
                }
                className="w-full h-11 px-3 border border-border rounded-md bg-card"
                required
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Description */}
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <textarea
                id="description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="e.g., Red/Blue Joy-Cons, Mario carrying case"
                className="w-full p-3 border border-border rounded-md bg-card min-h-[80px]"
              />
            </div>

            {/* Estimated Value */}
            <div className="space-y-2">
              <Label htmlFor="estimated_value">Estimated value ($)</Label>
              <Input
                id="estimated_value"
                type="number"
                step="0.01"
                min="0"
                value={formData.estimated_value}
                onChange={(e) => setFormData({ ...formData, estimated_value: e.target.value })}
                placeholder="299.99"
              />
              <p className="text-sm text-muted-foreground">
                Useful for your records if the item is lost or damaged
              </p>
            </div>

            {/* Where is it now? */}
            <div className="space-y-2">
              <Label htmlFor="current_location">Where is it now? *</Label>
              <select
                id="current_location"
                value={formData.current_location}
                onChange={(e) =>
                  setFormData({ ...formData, current_location: e.target.value as ItemLocation })
                }
                className="w-full h-11 px-3 border border-border rounded-md bg-card"
                required
              >
                {LOCATIONS.map((loc) => (
                  <option key={loc.value} value={loc.value}>
                    {loc.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Serial Number */}
            <div className="space-y-2">
              <Label htmlFor="serial_number">Serial number (optional)</Label>
              <Input
                id="serial_number"
                value={formData.serial_number}
                onChange={(e) => setFormData({ ...formData, serial_number: e.target.value })}
                placeholder="For electronics"
              />
            </div>

            {/* Purchase Date */}
            <div className="space-y-2">
              <Label htmlFor="purchase_date">Purchase date (optional)</Label>
              <Input
                id="purchase_date"
                type="date"
                value={formData.purchase_date}
                onChange={(e) => setFormData({ ...formData, purchase_date: e.target.value })}
              />
            </div>

            {/* Notes */}
            <div className="space-y-2">
              <Label htmlFor="notes">Special care instructions</Label>
              <textarea
                id="notes"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Any special care or handling instructions"
                className="w-full p-3 border border-border rounded-md bg-card min-h-[80px]"
              />
            </div>

            {error && (
              <div role="alert" className="p-3 bg-cg-error-subtle border border-cg-error-subtle rounded-md text-cg-error-dark text-sm">
                {error}
              </div>
            )}

            <div className="flex gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push(`/cases/${caseId}/children/${childId}/cubbie`)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Adding item…' : 'Add item'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
