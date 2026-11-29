'use client';

/**
 * Accessibility helpers shared by the court-form wizards (FL-300 … FL-342).
 *
 * - `useFormA11y(formId)` gives each field a stable id and the ARIA wiring
 *   (`aria-required`, `aria-invalid`, `aria-describedby`) for its error.
 * - `<FieldError>` renders the message under the field.
 * - `<ErrorSummary>` lists every problem at the top of the form, takes focus
 *   when it appears, and links each item to its field (switching section first).
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

export interface FormFieldError {
  /** Form-data key of the field. */
  field: string;
  /** Visible label of the field, used in the summary. */
  label: string;
  /** "What happened → what to do" message. */
  message: string;
  /** Wizard section index the field lives in. */
  section: number;
}

/** A required field definition used to validate before submit. */
export interface RequiredField<K extends string = string> {
  field: K;
  label: string;
  section: number;
  message?: string;
}

function toDomId(formId: string, field: string): string {
  return `${formId}-${field.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

/**
 * Stable label/field ids for wizards split into section sub-components that
 * don't validate. Same `id` / `field` shape as `useFormA11y`, no state.
 */
export function fieldIds(formId: string) {
  return {
    id: (field: string) => toDomId(formId, field),
    field: (field: string, opts: { required?: boolean } = {}) => ({
      id: toDomId(formId, field),
      ...(opts.required ? { 'aria-required': true as const } : {}),
    }),
  };
}

export function useFormA11y(formId: string) {
  const [errors, setErrors] = useState<FormFieldError[]>([]);
  // Bumped on every failed submit so <ErrorSummary> re-takes focus.
  const [summaryFocusKey, setSummaryFocusKey] = useState(0);

  const id = useCallback((field: string) => toDomId(formId, field), [formId]);
  const errorId = useCallback((field: string) => `${toDomId(formId, field)}-error`, [formId]);

  const errorFor = useCallback(
    (field: string) => errors.find((e) => e.field === field),
    [errors]
  );

  /**
   * Spread onto an input/select/textarea:
   * `<Input {...field('case_number', { required: true })} />`
   * `describedBy` adds extra hint ids.
   */
  const field = useCallback(
    (name: string, opts: { required?: boolean; describedBy?: string } = {}) => {
      const err = errors.find((e) => e.field === name);
      const describedBy = [opts.describedBy, err ? `${toDomId(formId, name)}-error` : undefined]
        .filter(Boolean)
        .join(' ');
      return {
        id: toDomId(formId, name),
        ...(opts.required ? { 'aria-required': true as const } : {}),
        ...(err ? { 'aria-invalid': true as const } : {}),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
      };
    },
    [errors, formId]
  );

  /** Clear one field's error once the user edits it. */
  const clearError = useCallback((name: string) => {
    setErrors((prev) => (prev.some((e) => e.field === name) ? prev.filter((e) => e.field !== name) : prev));
  }, []);

  /**
   * Check required fields. Returns true when valid. On failure, records the
   * errors and moves focus to the error summary.
   */
  const validate = useCallback(
    <K extends string>(required: RequiredField<K>[], values: Partial<Record<K, unknown>>) => {
      const next: FormFieldError[] = required
        .filter(({ field: f }) => {
          const v = values[f];
          return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
        })
        .map(({ field: f, label, section, message }) => ({
          field: f,
          label,
          section,
          message: message ?? `${label} is required. Enter it to continue.`,
        }));
      setErrors(next);
      if (next.length > 0) setSummaryFocusKey((n) => n + 1);
      return next.length === 0;
    },
    []
  );

  return { id, errorId, field, errors, errorFor, setErrors, clearError, validate, summaryFocusKey };
}

/**
 * Native checkbox with its text as the label (44px target). Used instead of
 * `@/components/ui/checkbox`, whose role="checkbox" button has no accessible name.
 */
export function CheckboxField({
  id,
  checked,
  onCheckedChange,
  children,
  labelClassName,
  className,
  disabled,
}: {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  children: ReactNode;
  labelClassName?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start gap-3 min-h-[44px] py-2 cursor-pointer ${className ?? ''}`}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onCheckedChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 accent-cg-sage"
      />
      <span className={labelClassName}>{children}</span>
    </label>
  );
}

/** Visual "required" asterisk. Screen readers get `aria-required` from the field instead. */
export function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-cg-error">
      {' '}*
    </span>
  );
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 flex items-center gap-1 text-sm text-cg-error">
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

interface ErrorSummaryProps {
  errors: FormFieldError[];
  /** Called when the user picks an error; should show that section then focus the field. */
  onSelect: (error: FormFieldError) => void;
  /** Changes on each failed submit; the summary takes focus when it does. */
  focusKey: number;
}

export function ErrorSummary({ errors, onSelect, focusKey }: ErrorSummaryProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusKey > 0 && ref.current) {
      ref.current.focus();
      ref.current.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    }
  }, [focusKey]);

  if (errors.length === 0) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      aria-labelledby="court-form-error-summary-title"
      className="rounded-lg border border-cg-error bg-cg-error-subtle p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-cg-error"
    >
      <h2 id="court-form-error-summary-title" className="flex items-center gap-2 text-base font-semibold text-cg-error-dark">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
        {errors.length === 1
          ? 'One field needs attention before you can submit'
          : `${errors.length} fields need attention before you can submit`}
      </h2>
      <ul className="mt-2 space-y-1">
        {errors.map((e) => (
          <li key={e.field}>
            <button
              type="button"
              onClick={() => onSelect(e)}
              className="min-h-[44px] text-left text-sm font-medium text-cg-error-dark underline underline-offset-2 hover:no-underline"
            >
              {e.message}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Focus a field by DOM id after the section it lives in has rendered. */
export function focusFieldById(domId: string) {
  // Wait for the section switch to paint.
  requestAnimationFrame(() => {
    const el = document.getElementById(domId);
    if (el) {
      el.focus();
      el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    }
  });
}
