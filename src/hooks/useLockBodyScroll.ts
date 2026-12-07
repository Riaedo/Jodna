import { useEffect } from 'react';

let activeScrollLocks = 0;
let prevBodyOverflow = '';
let prevHtmlOverflow = '';

/**
 * Locks background page scroll while one or more modals are open.
 * Uses a reference counter so nested modals release the lock only when all modals close.
 */
export const useLockBodyScroll = (isOpen: boolean): void => {
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;

    if (activeScrollLocks === 0) {
      prevBodyOverflow = document.body.style.overflow;
      prevHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
    }
    activeScrollLocks += 1;

    return () => {
      activeScrollLocks = Math.max(0, activeScrollLocks - 1);
      if (activeScrollLocks === 0) {
        document.body.style.overflow = prevBodyOverflow;
        document.documentElement.style.overflow = prevHtmlOverflow;
      }
    };
  }, [isOpen]);
};
