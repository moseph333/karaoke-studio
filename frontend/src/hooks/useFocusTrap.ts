/**
 * Focus Trap & Modal Accessibility Hook
 *
 * Implements WAI-ARIA modal dialog focus trapping, cycling focus on Tab/Shift+Tab,
 * auto-focusing initial controls, handling Escape dismissal, and restoring trigger focus.
 */

import { useEffect, useRef } from 'react';
import { focusQuietly } from '../utils/focusIntent';

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const elements = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return elements.filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.tabIndex === -1) return false;
    if (el.style.display === 'none' || el.style.visibility === 'hidden' || el.hidden) return false;
    return true;
  });
}

/**
 * The traps that are open, in the order they opened. Only the last one answers the keys:
 * two dialogs can be open at once (the sign-in question over Export or Help when a session
 * ends), and with each of them pulling Tab into itself the focus could never settle.
 */
const openTraps: symbol[] = [];

/** The notices' buttons, which stay in reach of Tab while a dialog is open. */
function noticeButtons(): HTMLElement[] {
  const notices = document.querySelector<HTMLElement>('section[aria-label="Notifications"]');
  if (!notices || notices.closest('[inert]')) return [];
  return getFocusableElements(notices);
}

export interface UseFocusTrapOptions {
  isOpen: boolean;
  onClose?: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  triggerRef?: React.RefObject<HTMLElement | null>;
  escapeDeactivates?: boolean;
}

export function useFocusTrap<T extends HTMLElement = HTMLDivElement>({
  isOpen,
  onClose,
  initialFocusRef,
  triggerRef,
  escapeDeactivates = true,
}: UseFocusTrapOptions): React.RefObject<T> {
  const containerRef = useRef<T | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  // 1. Initial focus placement and return focus on close
  useEffect(() => {
    if (!isOpen) return;

    previousActiveElementRef.current =
      triggerRef?.current ?? (document.activeElement as HTMLElement | null);

    const focusInitial = (): boolean => {
      const container = containerRef.current;
      if (!container) return false;

      if (document.activeElement && container.contains(document.activeElement)) {
        return true;
      }

      if (initialFocusRef?.current) {
        focusQuietly(initialFocusRef.current);
        return container.contains(document.activeElement);
      }

      const focusable = getFocusableElements(container);
      if (focusable.length > 0) {
        focusQuietly(focusable[0]);
      } else {
        focusQuietly(container);
      }
      return container.contains(document.activeElement) || document.activeElement === container;
    };

    const focusedImmediately = focusInitial();
    const rafId = focusedImmediately
      ? null
      : requestAnimationFrame(() => {
          focusInitial();
        });

    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      const prevEl = previousActiveElementRef.current;
      if (prevEl && typeof prevEl.focus === 'function' && prevEl.isConnected) {
        focusQuietly(prevEl);
      } else if (!document.activeElement || document.activeElement === document.body) {
        // The control that opened the dialog is gone (a deleted song's card, a screen that
        // changed): start again from the current screen's heading
        focusQuietly(document.querySelector<HTMLElement>('main [data-view-heading]'));
      }
    };
  }, [isOpen, initialFocusRef, triggerRef]);

  // 2. This trap's place among the open ones (its own effect: the key handler below is set
  // up again whenever onClose changes, which must not move the trap to the top)
  const trapId = useRef(Symbol('focus-trap'));
  useEffect(() => {
    if (!isOpen) return;
    const id = trapId.current;
    openTraps.push(id);
    return () => {
      const at = openTraps.indexOf(id);
      if (at >= 0) openTraps.splice(at, 1);
    };
  }, [isOpen]);

  // 3. Keyboard event handling: Escape dismissal & Tab cycling
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // A dialog under another one leaves the keys to the one on top
      if (openTraps[openTraps.length - 1] !== trapId.current) return;

      if (e.key === 'Escape' && escapeDeactivates) {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
        return;
      }

      if (e.key === 'Tab') {
        const container = containerRef.current;
        if (!container) return;

        const focusable = getFocusableElements(container);
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        // The round goes through the dialog and then the notices, whose buttons (Undo,
        // dismiss) would otherwise be out of the keyboard's reach until the dialog closed
        const notices = noticeButtons();
        const firstNotice = notices[0];
        const lastNotice = notices[notices.length - 1];
        const inNotices = active instanceof HTMLElement && notices.includes(active);
        const go = (to: HTMLElement) => {
          e.preventDefault();
          to.focus();
        };

        if (e.shiftKey) {
          if (active === first) go(lastNotice ?? last);
          else if (active === firstNotice) go(last);
          else if (!inNotices && !container.contains(active)) go(last);
        } else {
          if (active === last) go(firstNotice ?? first);
          else if (active === lastNotice) go(first);
          else if (!inNotices && !container.contains(active)) go(first);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, escapeDeactivates]);

  return containerRef;
}
