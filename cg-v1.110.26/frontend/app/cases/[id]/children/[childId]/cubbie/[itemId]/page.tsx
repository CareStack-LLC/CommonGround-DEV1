'use client';

import { useEffect, useState, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { BookOpen, Camera, Gamepad2, Guitar, Package, Pill, Trophy } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cubbieAPI, CubbieItem, ItemCategory, ItemLocation, childrenAPI, ChildProfile } from '@/lib/api';

const CATEGORIES: { value: ItemCategory; label: string }[] = [
  { value: 'electronics', label: 'Electronics' },
  { value: 'school', label: 'School' },
  { value: 'sports', label: 'Sports' },
  { value: 'medical', label: 'Medical' },
  { value: 'musical', label: 'Musical' },
  { value: 'other', label: 'Other' },
];

const CATEGORY_LABELS: Record<string, string> = {
  electronics: 'Electronics',
  school: 'School',
  sports: 'Sports',
  medical: 'Medical',
  musical: 'Musical',
  other: 'Other',
};

const LOCATION_LABELS: Record<string, string> = {
  parent_a: "Parent A's home",
  parent_b: "Parent B's home",
  child_traveling: 'Traveling with child',
};

const LOCATIONS: { value: ItemLocation; label: string }[] = [
  { value: 'parent_a', label: "At Parent A's home" },
  { value: 'parent_b', label: "At Parent B's home" },
  { value: 'child_traveling', label: 'Traveling with child' },
];

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  electronics: Gamepad2,
  school: BookOpen,
  sports: Trophy,
  medical: Pill,
  musical: Guitar,
  other: Package,
};

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function CubbieItemDetailPage() {
  const params = useParams();
  const router = useRouter();
  const caseId = params.id as string;
  const childId = params.childId as string;
  const itemId = params.itemId as string;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [item, setItem] = useState<CubbieItem | null>(null);
  const [child, setChild] = useState<ChildProfile | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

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

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);

      const [itemData, childData] = await Promise.all([
        cubbieAPI.getItem(itemId),
        childrenAPI.get(childId),
      ]);

      setItem(itemData);
      setChild(childData);
      setFormData({
        name: itemData.name || '',
        description: itemData.description || '',
        category: itemData.category as ItemCategory,
        estimated_value: itemData.estimated_value || '',
        purchase_date: itemData.purchase_date || '',
        serial_number: itemData.serial_number || '',
        notes: itemData.notes || '',
        current_location: itemData.current_location as ItemLocation,
      });
    } catch (err: unknown) {
      console.error('Failed to load item:', err);
      setError("We couldn't load this item. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const run = async () => {
      await loadData();
    };
    void run();
  }, [itemId, childId]);

  const handleSave = async () => {
    if (!item) return;

    try {
      setSaving(true);
      setError(null);
      const updated = await cubbieAPI.updateItem(item.id, {
        name: formData.name,
        description: formData.description || undefined,
        category: formData.category,
        estimated_value: formData.estimated_value ? parseFloat(formData.estimated_value) : undefined,
        purchase_date: formData.purchase_date || undefined,
        serial_number: formData.serial_number || undefined,
        notes: formData.notes || undefined,
        current_location: formData.current_location,
      });
      setItem(updated);
      setEditMode(false);
      setSuccess('Item updated.');
      setTimeout(() => setSuccess(null), 3000);
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't save your changes. Check your connection and try again."));
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !item) return;

    try {
      setUploadingPhoto(true);
      setError(null);
      await cubbieAPI.uploadItemPhoto(item.id, file);
      setSuccess('Photo uploaded.');
      setTimeout(() => setSuccess(null), 3000);
      loadData(); // Reload to get new photo URL
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't upload the photo. Try a smaller image or try again."));
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDelete = async () => {
    if (!item) return;

    try {
      setDeleting(true);
      await cubbieAPI.deleteItem(item.id);
      router.push(`/cases/${caseId}/children/${childId}/cubbie`);
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't remove this item. Try again in a moment."));
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  const CategoryIcon = (item && CATEGORY_ICONS[item.category]) || Package;

  const formatCurrency = (value: string | undefined) => {
    if (!value) return '-';
    const num = parseFloat(value);
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(num);
  };

  const formatDate = (dateStr: string | undefined) => {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  if (loading) {
    return (
      <div className="container mx-auto py-8 max-w-2xl">
        <div className="flex flex-col items-center justify-center gap-3 min-h-[400px]" role="status">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage" aria-hidden="true" />
          <p className="text-muted-foreground">Loading item…</p>
        </div>
      </div>
    );
  }

  if (!item) {
    return (
      <div className="container mx-auto py-8 max-w-2xl">
        <Card>
          <CardContent className="pt-6">
            <div className="text-center text-cg-error-dark">
              <p role="alert">{error || "We couldn't find this item. It may have been removed."}</p>
              <Link
                href={`/cases/${caseId}/children/${childId}/cubbie`}
                className={buttonVariants({ className: 'mt-4' })}
              >
                Back to cubbie
              </Link>
            </div>
          </CardContent>
        </Card>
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

      {/* Success/Error Messages */}
      {success && (
        <div role="status" className="mb-4 p-3 bg-cg-sage-subtle border border-cg-sage-subtle rounded-md text-cg-sage-dark text-sm">
          {success}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 p-3 bg-cg-error-subtle border border-cg-error-subtle rounded-md text-cg-error-dark text-sm">
          {error}
        </div>
      )}

      {/* Main Card */}
      <Card>
        <CardHeader>
          <div className="flex justify-between items-start">
            <div>
              <CardTitle className="text-2xl">{item.name}</CardTitle>
              <CardDescription>{CATEGORY_LABELS[item.category]}</CardDescription>
            </div>
            <div className="flex gap-2">
              {!editMode && (
                <>
                  <Button variant="outline" onClick={() => setEditMode(true)}>
                    Edit item
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="text-cg-error-dark hover:text-cg-error-deep"
                  >
                    Remove item
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {editMode ? (
            /* Edit Mode */
            <div className="space-y-4">
              {/* Photo */}
              <div className="space-y-2">
                <p className="text-sm font-medium" id="item-photo-label">Photo</p>
                <div className="flex items-start gap-4">
                  <button
                    type="button"
                    aria-label={item.photo_url ? 'Change item photo' : 'Add item photo'}
                    disabled={uploadingPhoto}
                    className="w-32 h-32 bg-muted rounded-lg flex items-center justify-center overflow-hidden cursor-pointer border-2 border-dashed border-border hover:border-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {item.photo_url ? (
                      <img
                        src={item.photo_url}
                        alt=""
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
                    onChange={handlePhotoUpload}
                    className="hidden"
                    aria-labelledby="item-photo-label"
                    tabIndex={-1}
                  />
                  {uploadingPhoto && <span className="text-sm text-muted-foreground" role="status">Uploading photo…</span>}
                </div>
              </div>

              {/* Item name */}
              <div className="space-y-2">
                <Label htmlFor="name">Item name *</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </div>

              {/* Category */}
              <div className="space-y-2">
                <Label htmlFor="category">Category *</Label>
                <select
                  id="category"
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value as ItemCategory })}
                  className="w-full h-11 px-3 border border-border rounded-md bg-card"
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
                />
              </div>

              {/* Where is it now? */}
              <div className="space-y-2">
                <Label htmlFor="current_location">Where is it now? *</Label>
                <select
                  id="current_location"
                  value={formData.current_location}
                  onChange={(e) => setFormData({ ...formData, current_location: e.target.value as ItemLocation })}
                  className="w-full h-11 px-3 border border-border rounded-md bg-card"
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
                <Label htmlFor="serial_number">Serial number</Label>
                <Input
                  id="serial_number"
                  value={formData.serial_number}
                  onChange={(e) => setFormData({ ...formData, serial_number: e.target.value })}
                />
              </div>

              {/* Purchase Date */}
              <div className="space-y-2">
                <Label htmlFor="purchase_date">Purchase date</Label>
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
                  className="w-full p-3 border border-border rounded-md bg-card min-h-[80px]"
                />
              </div>

              {/* Edit Actions */}
              <div className="flex gap-2 pt-4">
                <Button
                  variant="outline"
                  onClick={() => {
                    setEditMode(false);
                    // Reset form data
                    setFormData({
                      name: item.name || '',
                      description: item.description || '',
                      category: item.category as ItemCategory,
                      estimated_value: item.estimated_value || '',
                      purchase_date: item.purchase_date || '',
                      serial_number: item.serial_number || '',
                      notes: item.notes || '',
                      current_location: item.current_location as ItemLocation,
                    });
                  }}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button onClick={handleSave} disabled={saving}>
                  {saving ? 'Saving changes…' : 'Save changes'}
                </Button>
              </div>
            </div>
          ) : (
            /* View Mode */
            <>
              {/* Photo */}
              <div className="aspect-video bg-muted rounded-lg flex items-center justify-center overflow-hidden">
                {item.photo_url ? (
                  <img
                    src={item.photo_url}
                    alt={item.name}
                    className="w-full h-full object-contain rounded-lg"
                  />
                ) : (
                  <div className="text-center text-muted-foreground">
                    <CategoryIcon className="h-16 w-16 mx-auto mb-2" aria-hidden="true" />
                    <p className="text-sm">No photo yet</p>
                  </div>
                )}
              </div>

              {/* Current Location Badge */}
              <div className="flex justify-center">
                <span
                  className={`text-sm px-4 py-2 rounded-full ${
                    item.current_location === 'child_traveling'
                      ? 'bg-cg-amber-subtle text-cg-amber-dark'
                      : 'bg-muted text-foreground'
                  }`}
                >
                  {LOCATION_LABELS[item.current_location]}
                </span>
              </div>

              {/* Description */}
              {item.description && (
                <div>
                  <h3 className="font-medium text-foreground mb-1">Description</h3>
                  <p className="text-muted-foreground">{item.description}</p>
                </div>
              )}

              {/* Details Grid */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <h3 className="font-medium text-foreground mb-1">Estimated value</h3>
                  <p className="text-lg font-semibold">{formatCurrency(item.estimated_value)}</p>
                </div>
                <div>
                  <h3 className="font-medium text-foreground mb-1">Purchase date</h3>
                  <p>{formatDate(item.purchase_date)}</p>
                </div>
                <div>
                  <h3 className="font-medium text-foreground mb-1">Serial number</h3>
                  <p>{item.serial_number || '-'}</p>
                </div>
                <div>
                  <h3 className="font-medium text-foreground mb-1">Added</h3>
                  <p>{formatDate(item.created_at)}</p>
                </div>
              </div>

              {/* Notes */}
              {item.notes && (
                <div>
                  <h3 className="font-medium text-foreground mb-1">Special care instructions</h3>
                  <p className="text-muted-foreground bg-background p-3 rounded-md">{item.notes}</p>
                </div>
              )}

              {/* Update where it is */}
              <div className="border-t pt-6">
                <h3 className="font-medium text-foreground mb-3">Update where it is</h3>
                <div className="flex gap-2 flex-wrap">
                  {LOCATIONS.map((loc) => (
                    <Button
                      key={loc.value}
                      variant={item.current_location === loc.value ? 'default' : 'outline'}
                      size="sm"
                      aria-pressed={item.current_location === loc.value}
                      className="min-h-11"
                      onClick={async () => {
                        if (item.current_location !== loc.value) {
                          try {
                            setSaving(true);
                            const updated = await cubbieAPI.updateItem(item.id, {
                              current_location: loc.value,
                            });
                            setItem(updated);
                            setSuccess('Location updated.');
                            setTimeout(() => setSuccess(null), 2000);
                          } catch (err: unknown) {
                            setError(errorText(err, "We couldn't update the location. Try again in a moment."));
                          } finally {
                            setSaving(false);
                          }
                        }
                      }}
                      disabled={saving}
                    >
                      {loc.label}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Last Location Update */}
              {item.last_location_update && (
                <p className="text-sm text-muted-foreground">
                  Last location update: {formatDate(item.last_location_update)}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Delete confirmation dialog */}
      <Dialog
        open={showDeleteConfirm}
        onOpenChange={(open) => {
          if (!deleting) setShowDeleteConfirm(open);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Remove this item?</DialogTitle>
            <DialogDescription>
              &ldquo;{item.name}&rdquo; will be removed from the cubbie. It can be restored later if needed.
            </DialogDescription>
          </DialogHeader>
              <DialogFooter className="gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowDeleteConfirm(false)}
                  disabled={deleting}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  {deleting ? 'Removing item…' : 'Remove item'}
                </Button>
              </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
