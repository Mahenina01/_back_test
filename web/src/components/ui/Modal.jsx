import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { X } from 'lucide-react';

import { cx } from '../../lib/format';

const SIZES = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' };

// Fenêtre modale : plein écran en bas sur mobile (feuille), centrée sur ordinateur.
export default function Modal({ open, onClose, title, description, children, footer, size = 'md', dismissible = true, role = 'dialog' }) {
  const panelRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const onKeyDown = (event) => { if (event.key === 'Escape' && dismissible) onClose?.(); };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusable = panelRef.current?.querySelector('input, select, textarea, button:not([data-close])');
    (focusable || panelRef.current)?.focus();
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [open, onClose, dismissible]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && dismissible) onClose?.(); }}>
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-[1px]" aria-hidden="true" />
      <div
        ref={panelRef}
        tabIndex={-1}
        role={role}
        aria-modal="true"
        aria-label={title}
        className={cx('relative flex max-h-[92dvh] w-full animate-fade-in flex-col rounded-t-2xl border border-line bg-surface shadow-pop outline-none sm:rounded-card', SIZES[size] || SIZES.md)}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-title text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-body text-ink-soft">{description}</p>}
          </div>
          {dismissible && (
            <button type="button" data-close onClick={onClose} aria-label="Fermer" className="-mr-1 rounded-control p-1.5 text-ink-soft hover:bg-surface-muted hover:text-ink">
              <X className="h-5 w-5" strokeWidth={1.8} />
            </button>
          )}
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="safe-bottom flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
