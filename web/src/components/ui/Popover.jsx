import React, {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';

import { cx } from '../../lib/format';

const GAP = 8;      // entre le bouton et le menu
const MARGIN = 12;  // distance minimale aux bords de la fenêtre

// Menu déroulant léger : fermeture au clic extérieur et à Échap.
// Le menu est affiché au-dessus de la page (portail, position fixe) : dans un
// tableau à défilement horizontal, il n'est ni coupé ni source de défilement.
// Placé sous le bouton, ou au-dessus s'il manque de place en bas.
export default function Popover({ trigger, children, align = 'right', width = 'w-80', label }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const rootRef = useRef(null);
  const menuRef = useRef(null);

  const place = useCallback(() => {
    const anchor = rootRef.current?.getBoundingClientRect();
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const { offsetWidth: menuWidth, offsetHeight: menuHeight } = menu;
    const maxLeft = window.innerWidth - menuWidth - MARGIN;
    const left = Math.max(MARGIN, Math.min(align === 'right' ? anchor.right - menuWidth : anchor.left, maxLeft));
    const below = anchor.bottom + GAP;
    const above = anchor.top - GAP - menuHeight;
    const top = below + menuHeight > window.innerHeight - MARGIN && above >= MARGIN ? above : below;
    setPosition((current) => (current?.top === top && current?.left === left ? current : { top, left }));
  }, [align]);

  useLayoutEffect(() => {
    if (open) place();
    else setPosition(null);
  }, [open, place]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    // Suit le bouton : défilement (de la page ou du tableau), fenêtre redimensionnée, contenu chargé.
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    if (observer && menuRef.current) observer.observe(menuRef.current);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      observer?.disconnect();
    };
  }, [open, place]);

  return (
    <div ref={rootRef} className="relative">
      {trigger({ open, toggle: () => setOpen((value) => !value), props: { 'aria-expanded': open, 'aria-haspopup': 'dialog', 'aria-label': label } })}
      {open && createPortal(
        <div
          ref={menuRef}
          role="dialog"
          aria-label={label}
          style={{ top: position?.top ?? 0, left: position?.left ?? 0, visibility: position ? 'visible' : 'hidden' }}
          className={cx('fixed z-50 max-w-[calc(100vw-1.5rem)] animate-fade-in rounded-card border border-line bg-surface shadow-pop', width)}
        >
          {typeof children === 'function' ? children({ close: () => setOpen(false) }) : children}
        </div>,
        document.body,
      )}
    </div>
  );
}
