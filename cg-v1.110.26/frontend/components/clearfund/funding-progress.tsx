'use client';

interface FundingProgressProps {
  funded: number;
  total: number;
  className?: string;
  showLabels?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
}

export default function FundingProgress({
  funded,
  total,
  className = '',
  showLabels = true,
  size = 'md'
}: FundingProgressProps) {
  const percentage = total > 0 ? Math.min((funded / total) * 100, 100) : 0;
  const remaining = Math.max(total - funded, 0);

  const heightClasses = {
    sm: 'h-1.5',
    md: 'h-2',
    lg: 'h-3'
  };

  const getProgressColor = () => {
    if (percentage >= 100) return 'bg-cg-sage';
    if (percentage >= 75) return 'bg-cg-slate';
    return 'bg-cg-amber';
  };

  return (
    <div className={className}>
      {showLabels && (
        <div className="flex justify-between text-sm mb-1">
          <span className="text-muted-foreground">
            {formatCurrency(funded)} of {formatCurrency(total)} paid
          </span>
          <span className="font-medium text-foreground">{Math.round(percentage)}%</span>
        </div>
      )}

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percentage)}
        aria-label={`${formatCurrency(funded)} of ${formatCurrency(total)} paid`}
        className={`w-full bg-muted rounded-full overflow-hidden ${heightClasses[size]}`}
      >
        <div
          className={`${heightClasses[size]} ${getProgressColor()} rounded-full transition-all duration-300`}
          style={{ width: `${percentage}%` }}
        />
      </div>

      {showLabels && remaining > 0 && (
        <p className="text-sm text-muted-foreground mt-1">
          Outstanding: {formatCurrency(remaining)}
        </p>
      )}
    </div>
  );
}
