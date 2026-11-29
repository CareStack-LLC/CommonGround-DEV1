'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Check } from 'lucide-react';

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, checked, onCheckedChange, disabled, id, name, value, required, ...rest }, ref) => {
    // aria-* / title props describe the visible control (the button).
    const aria = Object.fromEntries(
      Object.entries(rest).filter(([k]) => k.startsWith('aria-') || k === 'title')
    );
    return (
      <>
        <button
          type="button"
          id={id}
          role="checkbox"
          aria-checked={checked}
          aria-required={required || undefined}
          disabled={disabled}
          onClick={() => !disabled && onCheckedChange?.(!checked)}
          className={cn(
            'peer h-4 w-4 shrink-0 rounded-[var(--portal-radius-sm)] border border-[var(--portal-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 transition-smooth',
            checked ? 'bg-[var(--portal-primary)] text-white' : 'bg-[var(--portal-surface)]',
            className
          )}
          {...aria}
        >
          {checked && (
            <Check className="h-3 w-3 text-current mx-auto" strokeWidth={3} aria-hidden="true" />
          )}
        </button>
        {/* Hidden input keeps native form submission working; it is a sibling,
            not a child, so there is no interactive element inside the button. */}
        <input
          type="checkbox"
          ref={ref}
          name={name}
          value={value}
          checked={!!checked}
          onChange={() => {}}
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
        />
      </>
    );
  }
);
Checkbox.displayName = 'Checkbox';

export { Checkbox };
