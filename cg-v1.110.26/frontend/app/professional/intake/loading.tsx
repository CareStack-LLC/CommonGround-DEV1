export default function Loading() {
  return (
    <div className="p-6 max-w-7xl mx-auto animate-pulse" role="status" aria-label="Loading the intake center">
      <span className="sr-only">Loading the intake center…</span>
      {/* Header skeleton */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <div className="h-8 w-44 bg-cg-sage-subtle rounded-lg mb-2" />
          <div className="h-4 w-64 bg-muted rounded" />
        </div>
        <div className="h-10 w-40 bg-cg-sage-subtle rounded-lg" />
      </div>

      {/* Stat cards skeleton - 2 cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-8">
        {[1, 2].map((i) => (
          <div key={i} className="bg-white rounded-xl border border-border p-6">
            <div className="flex items-center justify-between mb-3">
              <div className="h-4 w-28 bg-muted rounded" />
              <div className="h-8 w-8 bg-cg-sage-subtle rounded-lg" />
            </div>
            <div className="h-9 w-14 bg-cg-sage-subtle rounded mb-1" />
            <div className="h-3 w-32 bg-muted rounded" />
          </div>
        ))}
      </div>

      {/* Intake session list skeleton */}
      <div className="bg-white rounded-xl border border-border">
        <div className="p-5 border-b border-border flex items-center justify-between">
          <div className="h-5 w-36 bg-muted rounded" />
          <div className="h-8 w-24 bg-muted rounded-lg" />
        </div>
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="p-5 border-b border-border flex items-center gap-4"
          >
            <div className="h-10 w-10 bg-cg-sage-subtle rounded-full" />
            <div className="flex-1 min-w-0">
              <div className="h-4 w-40 bg-muted rounded mb-2" />
              <div className="h-3 w-52 bg-muted rounded" />
            </div>
            <div className="hidden md:flex items-center gap-2">
              <div className="h-6 w-24 bg-cg-sage-subtle rounded-full" />
              <div className="h-3 w-16 bg-muted rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
