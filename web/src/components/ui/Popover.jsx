import React, { useEffect, useRef, useState } from 'react';

import { cx } from '../../lib/format';

// Menu déroulant léger : fermeture au clic extérieur et à Échap.
export default function Popover({ trigger, children, align = 'right', width = 'w-80', label }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div ref={rootRef} className="relative">
      {trigger({ open, toggle: () => setOpen((value) => !value), props: { 'aria-expanded': open, 'aria-haspopup': 'dialog', 'aria-label': label } })}
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={cx('absolute top-full z-50 mt-2 max-w-[calc(100vw-1.5rem)] animate-fade-in rounded-card border border-line bg-surface shadow-pop', width, align === 'right' ? 'right-0' : 'left-0')}
        >
          {typeof children === 'function' ? children({ close: () => setOpen(false) }) : children}
        </div>
      )}
    </div>
  );
}
