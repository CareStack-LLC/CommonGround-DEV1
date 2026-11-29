'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { BookOpen, Gamepad2, Guitar, Package, Pill, Trophy } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cubbieAPI, CubbieItem, childrenAPI, ChildProfile } from '@/lib/api';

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

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  electronics: Gamepad2,
  school: BookOpen,
  sports: Trophy,
  medical: Pill,
  musical: Guitar,
  other: Package,
};

export default function ChildCubbiePage() {
  const params = useParams();
  const caseId = params.id as string;
  const childId = params.childId as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [child, setChild] = useState<ChildProfile | null>(null);
  const [items, setItems] = useState<CubbieItem[]>([]);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);

      const childData = await childrenAPI.get(childId);
      setChild(childData);

      const cubbieResponse = await cubbieAPI.listForChild(childId);
      setItems(cubbieResponse.items);
    } catch (err: unknown) {
      console.error('Failed to load cubbie items:', err);
      setError("We couldn't load this cubbie. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const run = async () => {
      await loadData();
    };
    void run();
  }, [childId]);

  const formatCurrency = (value: string | undefined) => {
    if (!value) return '-';
    const num = parseFloat(value);
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(num);
  };

  const totalValue = items.reduce((sum, item) => {
    return sum + (item.estimated_value ? parseFloat(item.estimated_value) : 0);
  }, 0);

  if (loading) {
    return (
      <div className="container mx-auto py-8">
        <div className="flex flex-col items-center justify-center gap-3 min-h-[400px]" role="status">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage" aria-hidden="true" />
          <p className="text-muted-foreground">Loading the cubbie…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto py-8">
        <Card>
          <CardContent className="pt-6">
            <div className="text-center text-cg-error-dark">
              <p role="alert">{error}</p>
              <Button onClick={loadData} className="mt-4">
                Try again
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8">
      {/* Back Button */}
      <div className="mb-6">
        <Link
          href={`/cases/${caseId}/children/${childId}`}
          className={buttonVariants({ variant: 'ghost' })}
        >
          <span aria-hidden="true">←</span> Back to {child?.first_name}&apos;s profile
        </Link>
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">{child?.first_name}&apos;s cubbie</h1>
          <p className="text-muted-foreground">
            Track high-value items that travel with {child?.first_name}
          </p>
        </div>
        <Link href={`/cases/${caseId}/children/${childId}/cubbie/new`} className={buttonVariants()}>
          <span aria-hidden="true">+</span> Add item
        </Link>
      </div>

      {/* Summary */}
      {items.length > 0 && (
        <Card className="mb-6">
          <CardContent className="pt-6">
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className="text-2xl font-bold">{items.length}</p>
                <p className="text-muted-foreground text-sm">Total items</p>
              </div>
              <div>
                <p className="text-2xl font-bold">
                  {formatCurrency(totalValue.toString())}
                </p>
                <p className="text-muted-foreground text-sm">Total value</p>
              </div>
              <div>
                <p className="text-2xl font-bold">
                  {items.filter((i) => i.current_location === 'child_traveling').length}
                </p>
                <p className="text-muted-foreground text-sm">Traveling now</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Items Grid */}
      {items.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => {
            const CategoryIcon = CATEGORY_ICONS[item.category] || Package;
            return (
            <Link
              key={item.id}
              href={`/cases/${caseId}/children/${childId}/cubbie/${item.id}`}
              className="block rounded-[var(--portal-radius-lg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
            >
            <Card className="h-full hover:border-cg-sage/40 transition-colors">
              <CardContent className="pt-6">
                {/* Item Photo */}
                <div className="aspect-square bg-muted rounded-lg mb-4 flex items-center justify-center overflow-hidden">
                  {item.photo_url ? (
                    <img
                      src={item.photo_url}
                      alt=""
                      className="w-full h-full object-cover rounded-lg"
                    />
                  ) : (
                    <CategoryIcon className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
                  )}
                </div>

                {/* Item Details */}
                <h3 className="font-semibold text-lg">{item.name}</h3>
                <p className="text-muted-foreground text-sm mb-2">
                  {CATEGORY_LABELS[item.category]}
                </p>

                <div className="flex justify-between items-center">
                  <span className="font-medium">
                    {formatCurrency(item.estimated_value)}
                  </span>
                  <span
                    className={`text-sm px-2 py-1 rounded-full ${
                      item.current_location === 'child_traveling'
                        ? 'bg-cg-amber-subtle text-cg-amber-dark'
                        : 'bg-muted text-foreground'
                    }`}
                  >
                    {LOCATION_LABELS[item.current_location]}
                  </span>
                </div>
              </CardContent>
            </Card>
            </Link>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <div className="text-center py-8">
              <Package className="h-12 w-12 mx-auto mb-4 text-muted-foreground" aria-hidden="true" />
              <p className="text-muted-foreground mb-4">
                No items added for {child?.first_name} yet.
              </p>
              <p className="text-muted-foreground text-sm mb-6">
                Items you add, like a school laptop, tablet or sports gear, show up here with where they are now.
              </p>
              <Link href={`/cases/${caseId}/children/${childId}/cubbie/new`} className={buttonVariants()}>
                Add first item
              </Link>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
