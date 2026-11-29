export default function Loading() {
  return (
    <div className="p-6 max-w-7xl mx-auto animate-pulse" role="status" aria-live="polite">
      <span className="sr-only">Loading firm settings…</span>
      {/* Header skeleton */}
      <div className="flex items-center justify-between mb-8" aria-hidden="true">
        <div>
          <div className="h-8 w-48 bg-cg-sage-subtle rounded-lg mb-2" />
          <div className="h-4 w-56 bg-muted rounded" />
        </div>
        <div className="h-10 w-28 bg-cg-sage-subtle rounded-lg" />
      </div>

      {/* Firm details card skeleton */}
      <div className="bg-card rounded-xl border border-border p-6 mb-8" aria-hidden="true">
        <div className="flex items-center gap-5 mb-6">
          <div className="h-16 w-16 bg-cg-sage-subtle rounded-xl flex-shrink-0" />
          <div>
            <div className="h-6 w-48 bg-muted rounded mb-2" />
            <div className="h-4 w-64 bg-muted rounded" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i}>
              <div className="h-3 w-16 bg-muted rounded mb-2" />
              <div className="h-5 w-32 bg-muted rounded" />
            </div>
          ))}
        </div>
      </div>

      {/* Team members section skeleton */}
      <div className="bg-card rounded-xl border border-border" aria-hidden="true">
        <div className="p-5 border-b border-border flex items-center justify-between">
          <div className="h-5 w-32 bg-muted rounded" />
          <div className="h-9 w-28 bg-cg-sage-subtle rounded-lg" />
        </div>
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="p-4 border-b border-border flex items-center gap-4"
          >
            <div className="h-11 w-11 bg-cg-sage-subtle rounded-full flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="h-4 w-36 bg-muted rounded mb-2" />
              <div className="h-3 w-28 bg-muted rounded" />
            </div>
            <div className="hidden sm:block h-6 w-20 bg-cg-sage-subtle rounded-full" />
            <div className="h-8 w-8 bg-muted rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}
