import React, { useId } from 'react';
import { cn } from '../../utils/cn';

// The focus ring of `variants.focusRing`, drawn round the track when its button has focus
const switchFocusRing =
  'group-focus-visible:ring-2 group-focus-visible:ring-theme-focus group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-theme-bg';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  description?: React.ReactNode;
  /**
   * Says the description aloud when it changes. For a switch whose description reports what
   * turning it on did ("Waiting for the microphone", "The browser was not allowed…"): a
   * description is read with the switch's name, and not again when its words change.
   */
  announceDescription?: boolean;
  disabled?: boolean;
  testId?: string;
  className?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  announceDescription = false,
  disabled = false,
  testId,
  className,
}) => {
  const labelId = `switch-label-${useId().replace(/:/g, '')}`;
  const descriptionId = `${labelId}-about`;
  return (
    <div className={cn('flex min-h-[44px] items-center justify-between gap-3', className)}>
      <div className="min-w-0">
        <span id={labelId} className="block text-sm font-medium text-theme-text">
          {label}
        </span>
        {description && (
          <span
            id={descriptionId}
            aria-live={announceDescription ? 'polite' : undefined}
            className="block text-xs text-theme-text-muted"
          >
            {description}
          </span>
        )}
      </div>
      {/* The button is the 44 px a finger needs; the track it draws stays 24 px tall. With
          a mouse the button is the track's own size */}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        // What the switch does is read with its name, not left for whoever looks beside it
        aria-describedby={description ? descriptionId : undefined}
        disabled={disabled}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className="group inline-flex h-11 min-w-[44px] shrink-0 items-center focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 mouse:h-6"
      >
        <span
          aria-hidden="true"
          className={cn(
            'relative inline-flex h-6 w-11 items-center border transition-colors duration-200',
            checked
              ? 'border-transparent bg-theme-accent'
              : 'border-theme-border bg-theme-surface-raised',
            switchFocusRing
          )}
        >
          <span
            className={cn(
              'inline-block h-4 w-4 bg-white transition-transform duration-200',
              checked ? 'translate-x-6' : 'translate-x-1'
            )}
          />
        </span>
      </button>
    </div>
  );
};
