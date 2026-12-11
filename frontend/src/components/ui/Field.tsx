import React, { cloneElement, isValidElement, useId } from 'react';
import { cn } from '../../utils/cn';

export const inputBase =
  'w-full min-h-[44px] border border-theme-border bg-transparent px-3 text-base mouse:text-sm text-theme-text placeholder:text-theme-text-muted transition-colors focus:border-theme-accent focus:outline-none focus:ring-1 focus:ring-theme-focus disabled:cursor-not-allowed disabled:opacity-60';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...rest }, ref) => (
  <input ref={ref} className={cn(inputBase, className)} {...rest} />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...rest }, ref) => (
  <textarea ref={ref} className={cn(inputBase, 'py-2.5 leading-relaxed', className)} {...rest} />
));
Textarea.displayName = 'Textarea';

interface ControlProps {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

export interface FieldProps {
  label: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * A label over a control, with a hint or an error under it. The note is tied to the control
 * it is about (`aria-describedby`, and `aria-invalid` for an error) when that control is the
 * field's one child and carries the id the label points at; an error is also an alert, so it
 * is read out when it appears and not only found by whoever looks under the field.
 */
export const Field: React.FC<FieldProps> = ({
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
}) => {
  const noteId = `field-note-${useId().replace(/:/g, '')}`;
  const note = error || hint ? noteId : undefined;
  let control = children;
  if (note && htmlFor && isValidElement<ControlProps>(children) && children.props.id === htmlFor) {
    const described = [children.props['aria-describedby'], note].filter(Boolean).join(' ');
    control = cloneElement(children, {
      'aria-describedby': described,
      ...(error ? { 'aria-invalid': true } : {}),
    });
  }
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="block text-sm font-semibold text-theme-text">
        {label}
      </label>
      {control}
      {error ? (
        <p id={noteId} role="alert" className="text-sm text-theme-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={noteId} className="text-sm text-theme-text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
};
