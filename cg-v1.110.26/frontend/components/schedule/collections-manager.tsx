'use client';

import { useState, useEffect } from 'react';
import { Plus, Edit2, Trash2, Star } from 'lucide-react';
import {
  collectionsAPI,
  MyTimeCollection,
  CreateCollectionRequest,
  UpdateCollectionRequest,
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';

interface CollectionsManagerProps {
  caseId: string;
  onCollectionSelect?: (collection: MyTimeCollection) => void;
}

// Preset colors for quick selection (each listed once so keys and labels are unique)
const PRESET_COLORS: { value: string; name: string }[] = [
  { value: 'var(--cg-slate)', name: 'Slate' },
  { value: 'var(--cg-sage)', name: 'Sage' },
  { value: 'var(--cg-slate-light)', name: 'Light slate' },
  { value: 'var(--cg-amber)', name: 'Amber' },
  { value: 'var(--cg-error)', name: 'Red' },
  { value: 'var(--cg-sage-light)', name: 'Light sage' },
];

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function CollectionsManager({
  caseId,
  onCollectionSelect,
}: CollectionsManagerProps) {
  // Collections are keyed by case so a new caseId shows the loading state until its data arrives.
  const [loaded, setLoaded] = useState<{ caseId: string; items: MyTimeCollection[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form state
  const [formData, setFormData] = useState({
    name: '',
    color: 'var(--cg-slate)',
    is_default: false,
  });

  useEffect(() => {
    let alive = true;
    // Only load user's own collections
    collectionsAPI
      .listForCase(caseId, false)
      .then((data) => {
        if (!alive) return;
        setLoaded({ caseId, items: data });
        setError(null);
      })
      .catch((err: unknown) => {
        console.error('Error loading collections:', err);
        if (!alive) return;
        setLoaded({ caseId, items: [] });
        setError(errorText(err, "We couldn't load your collections. Refresh the page to try again."));
      });
    return () => {
      alive = false;
    };
  }, [caseId]);

  const isLoading = !loaded || loaded.caseId !== caseId;
  const collections = loaded?.items ?? [];
  const setCollections = (items: MyTimeCollection[]) => setLoaded({ caseId, items });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      if (editingId) {
        // Update existing
        const updated = await collectionsAPI.update(editingId, formData as UpdateCollectionRequest);
        setCollections(collections.map(c => c.id === editingId ? updated : c));
      } else {
        // Create new
        const newCollection = await collectionsAPI.create({
          case_id: caseId,
          ...formData,
        } as CreateCollectionRequest);
        setCollections([...collections, newCollection]);
      }

      // Reset form
      setFormData({ name: '', color: 'var(--cg-slate)', is_default: false });
      setShowForm(false);
      setEditingId(null);
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't save this collection. Try again."));
      console.error('Error saving collection:', err);
    }
  };

  const handleEdit = (collection: MyTimeCollection) => {
    setFormData({
      name: collection.name,
      color: collection.color,
      is_default: collection.is_default,
    });
    setEditingId(collection.id);
    setShowForm(true);
  };

  const handleDelete = async (collectionId: string) => {
    if (!confirm('Delete this collection? This can’t be undone.')) return;

    try {
      await collectionsAPI.delete(collectionId);
      setCollections(collections.filter(c => c.id !== collectionId));
    } catch (err: unknown) {
      setError(errorText(err, "We couldn't delete this collection. Try again."));
      console.error('Error deleting collection:', err);
    }
  };

  const cancelForm = () => {
    setFormData({ name: '', color: 'var(--cg-slate)', is_default: false });
    setShowForm(false);
    setEditingId(null);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-muted-foreground">Loading your collections…</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">My time collections</h2>
        {!showForm && (
          <Button
            type="button"
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add collection
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="bg-cg-error-subtle border border-cg-error-subtle text-cg-error-dark px-4 py-3 rounded">
          {error}
        </div>
      )}

      {/* Create/Edit Form */}
      {showForm && (
        <Card className="p-4 border border-cg-slate-subtle bg-cg-slate-subtle">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="collection-name">Collection name</Label>
              <Input
                id="collection-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Work hours, Family time"
                required
                aria-describedby="collection-name-hint"
                className="mt-1"
              />
              <p id="collection-name-hint" className="text-sm text-muted-foreground mt-1">
                This is private. Only you can see this name.
              </p>
            </div>

            <fieldset>
              <legend className="text-sm font-medium">Color</legend>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {PRESET_COLORS.map((color) => (
                  <button
                    key={color.value}
                    type="button"
                    onClick={() => setFormData({ ...formData, color: color.value })}
                    className={`w-11 h-11 rounded-full border-2 ${
                      formData.color === color.value ? 'border-foreground ring-2 ring-offset-2 ring-foreground' : 'border-border'
                    }`}
                    style={{ backgroundColor: color.value }}
                    aria-label={`Use ${color.name}`}
                    aria-pressed={formData.color === color.value}
                  />
                ))}
                <Label htmlFor="collection-custom-color" className="sr-only">
                  Custom color
                </Label>
                <Input
                  id="collection-custom-color"
                  type="color"
                  value={formData.color.startsWith('#') ? formData.color : '#2D6A8F'}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  className="w-16 h-11 cursor-pointer"
                />
              </div>
            </fieldset>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="is_default"
                checked={formData.is_default}
                onChange={(e) => setFormData({ ...formData, is_default: e.target.checked })}
                className="rounded h-5 w-5"
              />
              <Label htmlFor="is_default" className="cursor-pointer">
                Set as default collection
              </Label>
            </div>

            <div className="flex gap-2">
              <Button type="submit" className="flex-1">
                {editingId ? 'Save collection' : 'Create collection'}
              </Button>
              <Button type="button" onClick={cancelForm} variant="outline">
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Collections List */}
      {collections.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-foreground mb-2">No collections yet</p>
          <p className="text-sm text-muted-foreground">
            Collections you create to organize your time show up here. Choose Add collection to start.
          </p>
        </Card>
      ) : (
        <div className="grid gap-3">
          {collections.map((collection) => {
            const name = (
              <>
                {/* Color indicator */}
                <span
                  className="w-4 h-4 rounded-full flex-shrink-0"
                  style={{ backgroundColor: collection.color }}
                  aria-hidden="true"
                />
                <span className="font-medium">{collection.name}</span>
                {collection.is_default && (
                  <>
                    <Star className="h-4 w-4 text-cg-amber fill-cg-amber" aria-hidden="true" />
                    <span className="sr-only">(default)</span>
                  </>
                )}
              </>
            );
            return (
              <Card
                key={collection.id}
                className={`p-4 ${collection.is_default ? 'border-2 border-cg-slate' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  {onCollectionSelect ? (
                    <button
                      type="button"
                      onClick={() => onCollectionSelect(collection)}
                      className="flex flex-1 min-h-11 items-center gap-3 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]"
                    >
                      {name}
                    </button>
                  ) : (
                    <div className="flex flex-1 min-h-11 items-center gap-3">{name}</div>
                  )}

                  {/* Actions */}
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      aria-label={`Edit ${collection.name}`}
                      size="icon"
                      variant="ghost"
                      onClick={() => handleEdit(collection)}
                    >
                      <Edit2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    {!collection.is_default && (
                      <Button
                        type="button"
                        aria-label={`Delete ${collection.name}`}
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDelete(collection.id)}
                        className="text-cg-error hover:text-cg-error-dark hover:bg-cg-error-subtle"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Helper text */}
      <p className="text-sm text-muted-foreground text-center">
        Collections help you organize your schedule. The other parent sees these only as general labels like &ldquo;Your time&rdquo;.
      </p>
    </div>
  );
}
