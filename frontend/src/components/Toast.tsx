/**
 * Toast Notification Component
 *
 * Renders non-intrusive notification toasts (success, error, warning, info)
 * with auto-dismiss timers, pause-on-hover, an optional action button, and dismiss buttons.
 * Screen readers hear them through two live regions that stay mounted: a polite one, and an
 * assertive one for errors.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Toast, ToastType } from '../types';
import { useFocusKept } from '../hooks/useFocusKept';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { cn } from '../utils/cn';
import { Button } from './ui/Button';
import { focusRing } from './ui/variants';

const TOAST_VARIANTS: Record<ToastType, { Icon: typeof Info; border: string; icon: string }> = {
  success: { Icon: CheckCircle2, border: 'border-theme-success', icon: 'text-theme-success' },
  error: { Icon: AlertCircle, border: 'border-theme-danger', icon: 'text-theme-danger' },
  warning: { Icon: AlertTriangle, border: 'border-theme-warning', icon: 'text-theme-warning' },
  info: { Icon: Info, border: 'border-theme-border', icon: 'text-theme-text-muted' },
};

interface ToastItemProps {
  toast: Toast;
  /** `acted`: its button was pressed, so what its `onExpire` would do is not done. */
  onDismiss: (id: string, acted?: boolean) => void;
}

export const ToastItem: React.FC<ToastItemProps> = ({ toast, onDismiss }) => {
  // The timer waits while the pointer is over the toast or keyboard focus is inside it
  // (reaching its buttons by keyboard used to race the timer)
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const isPaused = isHovered || hasFocus;

  useEffect(() => {
    const duration = toast.duration ?? 4000;
    if (duration <= 0 || isPaused) return;

    const timer = setTimeout(() => {
      onDismiss(toast.id);
    }, duration);

    return () => clearTimeout(timer);
  }, [toast.id, toast.duration, isPaused, onDismiss]);

  const style = TOAST_VARIANTS[toast.type] ?? TOAST_VARIANTS.info;
  const Icon = style.Icon;
  const action = toast.action;

  return (
    <div
      data-toast-type={toast.type}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setHasFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHasFocus(false);
      }}
      className={cn(
        'pointer-events-auto flex w-full max-w-sm items-start gap-3 border-2 bg-theme-bg p-3.5 text-theme-text motion-safe:animate-fade-in',
        style.border
      )}
    >
      <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', style.icon)} aria-hidden="true" />
      <div className="min-w-0 flex-1 break-words pt-0.5 text-sm leading-snug">{toast.message}</div>
      {action && (
        <Button
          size="sm"
          variant="primary"
          className="-my-1 shrink-0"
          onClick={() => {
            action.onClick();
            onDismiss(toast.id, true);
          }}
        >
          {action.label}
        </Button>
      )}
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className={cn(
          // A fingertip's 44 px, drawn into the toast's own padding so the toast is no taller
          '-m-2 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-theme-text-muted transition-colors hover:bg-theme-surface-subtle hover:text-theme-text mouse:-m-1 mouse:min-h-[36px] mouse:min-w-[36px]',
          focusRing
        )}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
};

/** Which lower corner of a wide screen the notices take; narrower screens are not changed. */
export type ToastSide = 'end' | 'start';

interface ToastContainerProps {
  toasts: Toast[];
  onDismiss: (id: string, acted?: boolean) => void;
  /** `start` on a screen whose right-hand column is worked in while notices come up (a
   *  show's host screen adds singers there): from the `lg` width up they take the left. */
  side?: ToastSide;
}

// Never display: none, even empty: a hidden live region drops out of the accessibility tree
const liveList = 'flex w-full flex-col items-center gap-2.5 sm:items-end';
const corner: Record<ToastSide, string> = { end: '', start: 'lg:left-5 lg:right-auto' };
const listSide: Record<ToastSide, string> = { end: '', start: 'lg:items-start' };

/**
 * Both live regions stay mounted, empty or not: screen readers announce what is added to a
 * live region that already exists, and often miss one that appears together with its text.
 * Errors interrupt; the rest wait their turn. (No role="status": the processing view owns it.)
 */
export const ToastContainer: React.FC<ToastContainerProps> = ({
  toasts,
  onDismiss,
  side = 'end',
}) => {
  const regionRef = useRef<HTMLElement>(null);
  /** What had the focus before the keyboard came to the notices. */
  const cameFrom = useRef<HTMLElement | null>(null);
  const keepFocus = useFocusKept();
  // A notice put away from the keyboard takes its own buttons with it: the focus goes to the
  // next notice, else back to where it came from, never to the page. A notice that leaves
  // by itself moves nothing (its clock stops while the focus is in it)
  const dismiss = (id: string, acted?: boolean) => {
    if (regionRef.current?.contains(document.activeElement)) {
      keepFocus(
        () =>
          regionRef.current?.querySelector<HTMLElement>('button') ??
          (cameFrom.current?.isConnected ? cameFrom.current : null)
      );
    }
    onDismiss(id, acted);
  };
  return (
    <section
      ref={regionRef}
      onFocus={(e) => {
        const from = e.relatedTarget;
        if (from instanceof HTMLElement && !e.currentTarget.contains(from)) cameFrom.current = from;
      }}
      aria-label="Notifications"
      data-side={side}
      className={`pointer-events-none fixed inset-x-0 bottom-[calc(var(--dock-height,env(safe-area-inset-bottom,0px))+1rem)] z-[60] flex flex-col items-center gap-2.5 px-4 sm:inset-x-auto sm:right-5 sm:w-full sm:max-w-sm sm:items-end sm:px-0 ${corner[side]} ${listSide[side]}`}
    >
      <div
        aria-live="polite"
        aria-relevant="additions text"
        className={`${liveList} ${listSide[side]}`}
      >
        {toasts
          .filter((toast) => toast.type !== 'error')
          .map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
      </div>
      <div
        aria-live="assertive"
        aria-relevant="additions text"
        className={`${liveList} ${listSide[side]}`}
      >
        {toasts
          .filter((toast) => toast.type === 'error')
          .map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
      </div>
    </section>
  );
};
