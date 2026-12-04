'use client';

import { Switch } from '@/components/ui/switch';

/**
 * One on/off ARIA setting: this parent's choice, the other parent's choice,
 * and what applies to the family (the stricter of the two).
 */
interface Props {
  id: string;
  label: string;
  description: string;
  mine: boolean;
  /** The other parent's choice, or null when there is no other parent / personal setting. */
  other?: boolean | null;
  /** What applies to the family. Omit for personal settings. */
  applies?: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}

const onOff = (v: boolean) => (v ? 'On' : 'Off');

export function AriaSettingRow({ id, label, description, mine, other, applies, disabled, onChange }: Props) {
  return (
    <div className="flex items-start justify-between gap-4 py-4">
      <div className="space-y-1">
        <label htmlFor={id} className="text-base font-medium text-foreground">
          {label}
        </label>
        <p className="text-sm text-muted-foreground">{description}</p>
        {applies !== undefined && (
          <p className="text-sm text-muted-foreground">
            {other !== undefined && other !== null ? `Other parent: ${onOff(other)} · ` : ''}
            <span className="font-medium text-foreground">For your family: {onOff(applies)}</span>
          </p>
        )}
      </div>
      <Switch id={id} checked={mine} disabled={disabled} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}
