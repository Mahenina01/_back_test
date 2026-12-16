import React from 'react';

import { cx } from '../../lib/format';

// Interrupteur accessible (role="switch"). L'état affiché est celui passé en
// prop : pour un équipement, c'est l'état confirmé, jamais l'état demandé.
export default function Toggle({ checked, onChange, disabled, label, pending = false, className }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      aria-busy={pending || undefined}
      disabled={disabled || pending}
      onClick={() => onChange?.(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        // Allumé : jaune de la charte ; éteint : gris.
        checked ? 'bg-brand ring-1 ring-inset ring-brand-strong/50' : 'bg-ink-faint/40',
        pending && 'animate-pulse',
        className,
      )}
    >
      <span className={cx('inline-block h-5 w-5 rounded-full bg-surface shadow transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-0.5')} />
    </button>
  );
}
