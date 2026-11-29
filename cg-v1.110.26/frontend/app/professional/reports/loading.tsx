export default function Loading() {
  return (
    <div className="p-6 max-w-7xl mx-auto animate-pulse" role="status">
      <span className="sr-only">Loading reports…</span>
      {/* Header skeleton */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <div className="h-8 w-36 bg-cg-sage-subtle rounded-lg mb-2" />
          <div className="h-4 w-60 bg-muted rounded" />
        </div>
        <div className="h-10 w-36 bg-cg-sage-subtle rounded-lg" />
      </div>

      {/* Report type cards skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="bg-card rounded-xl border border-border p-5 flex flex-col items-center text-center"
          >
            <div className="h-12 w-12 bg-cg-sage-subtle rounded-xl mb-3" />
            <div className="h-4 w-24 bg-muted rounded mb-2" />
            <div className="h-3 w-32 bg-muted rounded" />
          </div>
        ))}
      </div>

      {/* Recent reports list skeleton */}
      <div className="bg-card rounded-xl border border-border">
        <div className="p-5 border-b border-border flex items-center justify-between">
          <div className="h-5 w-32 bg-muted rounded" />
          <div className="h-8 w-20 bg-muted rounded-lg" />
        </div>
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="p-4 border-b border-border flex items-center gap-4"
          >
            <div className="h-10 w-10 bg-cg-sage-subtle rounded-lg flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="h-4 w-48 bg-muted rounded mb-2" />
              <div className="h-3 w-36 bg-muted rounded" />
            </div>
            <div className="hidden sm:block h-6 w-20 bg-muted rounded-full" />
            <div className="h-8 w-8 bg-muted rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}
