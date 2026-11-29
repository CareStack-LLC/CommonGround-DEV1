'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cubbieAPI, CubbieItem, childrenAPI, ChildProfile } from '@/lib/api';
import {
  ChevronLeft,
  Plus,
  Package,
  MapPin,
  DollarSign,
  Loader2,
  Gamepad2,
  BookOpen,
  Trophy,
  Pill,
  Music,
  type LucideIcon,
} from 'lucide-react';

const CATEGORY_LABELS: Record<string, string> = {
  electronics: 'Electronics',
  school: 'School',
  sports: 'Sports',
  medical: 'Medical',
  musical: 'Musical',
  other: 'Other',
};

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  electronics: Gamepad2,
  school: BookOpen,
  sports: Trophy,
  medical: Pill,
  musical: Music,
  other: Package,
};

function isAuthError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : '';
  return message.includes('401') || message.includes('Unauthorized');
}

function ChildCubbiePageContent() {
  const params = useParams();
  const router = useRouter();
  const familyFileId = params.id as string;
  const childId = params.childId as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [child, setChild] = useState<ChildProfile | null>(null);
  const [items, setItems] = useState<CubbieItem[]>([]);

  const handleAuthError = (err: unknown) => {
    if (isAuthError(err)) {
      router.push('/login');
      return true;
    }
    return false;
  };

  // State is only set in promise callbacks, so this can run from an effect.
  const fetchData = () =>
    (async () => {
      const childData = await childrenAPI.get(childId);
      setChild(childData);

      const cubbieResponse = await cubbieAPI.listForChild(childId);
      setItems(cubbieResponse.items);
      setError(null);
    })()
      .catch((err: unknown) => {
        if (handleAuthError(err)) return;
        setError("We couldn't load the items in this cubbie. Check your connection and try again.");
      })
      .finally(() => setLoading(false));

  const loadData = () => {
    setLoading(true);
    setError(null);
    void fetchData();
  };

  useEffect(() => {
    void fetchData();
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
      <div className="min-h-screen bg-background">
        <Navigation />
        <PageContainer className="pb-32">
          <div className="flex flex-col items-center justify-center gap-3 min-h-[400px]" role="status">
            <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
            <p className="text-muted-foreground font-medium">Loading cubbie items…</p>
          </div>
        </PageContainer>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <PageContainer className="pb-32">
          <Card className="bg-card border-border">
            <CardContent className="pt-6">
              <div className="text-center">
                <p role="alert" className="text-destructive">{error}</p>
                <Button onClick={loadData} className="mt-4">
                  Try again
                </Button>
              </div>
            </CardContent>
          </Card>
        </PageContainer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <PageContainer className="pb-32">
        {/* Back Button */}
        <Link
          href={`/family-files/${familyFileId}/children/${childId}`}
          className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-[var(--portal-primary)] transition-colors font-medium mb-6"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Back to {child?.first_name}&apos;s profile
        </Link>

        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-bold text-foreground sm:text-3xl" style={{ fontFamily: 'var(--font-serif)' }}>
              {child?.first_name}&apos;s cubbie
            </h1>
            <p className="mt-1 text-muted-foreground font-medium">
              Track high-value items that travel with {child?.first_name}
            </p>
          </div>
          <Button asChild>
            <Link href={`/family-files/${familyFileId}/children/${childId}/cubbie/new`}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add item
            </Link>
          </Button>
        </div>

        {/* Summary */}
        {items.length > 0 && (
          <div className="bg-card rounded-2xl border border-border mb-8 p-6">
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <div className="flex items-center justify-center gap-2 mb-2">
                  <div className="w-10 h-10 rounded-xl bg-cg-sage/10 flex items-center justify-center">
                    <Package className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-foreground">{items.length}</p>
                <p className="text-muted-foreground text-sm font-semibold">Total items</p>
              </div>
              <div>
                <div className="flex items-center justify-center gap-2 mb-2">
                  <div className="w-10 h-10 rounded-xl bg-cg-sage/10 flex items-center justify-center">
                    <DollarSign className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-foreground">
                  {formatCurrency(totalValue.toString())}
                </p>
                <p className="text-muted-foreground text-sm font-semibold">Total value</p>
              </div>
              <div>
                <div className="flex items-center justify-center gap-2 mb-2">
                  <div className="w-10 h-10 rounded-xl bg-cg-sage/10 flex items-center justify-center">
                    <MapPin className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-foreground">
                  {items.filter((i) => i.current_location === 'child_traveling').length}
                </p>
                <p className="text-muted-foreground text-sm font-semibold">Traveling</p>
              </div>
            </div>
          </div>
        )}

        {/* Items Grid */}
        {items.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => {
              const CategoryIcon = CATEGORY_ICONS[item.category] || Package;
              return (
              <Link
                key={item.id}
                href={`/family-files/${familyFileId}/children/${childId}/cubbie/${item.id}`}
                className="block bg-card rounded-2xl border border-border hover:border-[var(--portal-primary)]/40 transition-colors overflow-hidden group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)] focus-visible:ring-offset-2"
              >
                <div className="p-5">
                  {/* Item Photo */}
                  <div className="aspect-square bg-muted rounded-xl mb-4 flex items-center justify-center overflow-hidden border border-border">
                    {item.photo_url ? (
                      <img
                        src={item.photo_url}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <CategoryIcon className="h-16 w-16 text-muted-foreground" aria-hidden="true" />
                    )}
                  </div>

                  {/* Item Details */}
                  <h3 className="font-bold text-lg text-foreground mb-1 group-hover:text-[var(--portal-primary)] transition-colors" style={{ fontFamily: 'var(--font-serif)' }}>{item.name}</h3>
                  <p className="text-muted-foreground text-sm mb-3 font-medium">
                    {CATEGORY_LABELS[item.category]}
                  </p>

                  <div className="flex justify-between items-center pt-3 border-t border-border">
                    <span className="font-bold text-foreground">
                      {formatCurrency(item.estimated_value)}
                    </span>
                    <span
                      className={`text-xs font-bold px-2 py-1 rounded-full ${item.current_location === 'child_traveling'
                        ? 'bg-cg-amber-subtle text-cg-amber-dark'
                        : 'bg-muted text-muted-foreground'
                        }`}
                    >
                      {item.current_location === 'child_traveling' ? 'Traveling' : 'Home'}
                    </span>
                  </div>
                </div>
              </Link>
              );
            })}
          </div>
        ) : (
          <div className="bg-card rounded-2xl border border-border p-10 text-center">
            <Package className="h-10 w-10 text-[var(--portal-primary)] mx-auto mb-6" aria-hidden="true" />
            <h3 className="text-xl font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
              No items registered for {child?.first_name} yet
            </h3>
            <p className="text-muted-foreground font-medium mb-8 max-w-md mx-auto">
              Items you add here, like tablets, school laptops or sports gear, show up with where they are right now.
            </p>
            <Button asChild size="lg">
              <Link href={`/family-files/${familyFileId}/children/${childId}/cubbie/new`}>
                <Plus className="h-5 w-5" aria-hidden="true" />
                Add first item
              </Link>
            </Button>
          </div>
        )}
      </PageContainer>
    </div>
  );
}

export default function ChildCubbiePage() {
  return (
    <ProtectedRoute>
      <ChildCubbiePageContent />
    </ProtectedRoute>
  );
}
