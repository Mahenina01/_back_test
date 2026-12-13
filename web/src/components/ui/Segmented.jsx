import React from 'react';

import { cx } from '../../lib/format';

// Choix exclusif compact (périodes, filtres). Défile horizontalement sur mobile.
// tone="strong" : bouton actif bien visible (commandes d'un équipement).
export default function Segmented({
  options, value, onChange, label, size = 'md', tone = 'default', className,
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex max-w-full overflow-x-auto rounded-control border border-line bg-surface-muted p-0.5', className)}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cx(
              'whitespace-nowrap rounded-[6px] font-medium transition-colors',
              size === 'sm' ? 'px-2.5 py-1 text-caption' : 'px-3 py-1.5 text-body',
              selected && tone === 'strong' && 'bg-primary text-ink-inverse shadow-card ring-1 ring-inset ring-brand/70',
              selected && tone !== 'strong' && 'bg-surface text-ink shadow-card',
              !selected && 'text-ink-soft hover:bg-surface hover:text-ink',
            )}
          >
            {option.label}
            {option.count !== undefined && <span className={cx('num ml-1.5', selected && tone === 'strong' ? 'text-ink-inverse/70' : 'text-ink-faint')}>{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
