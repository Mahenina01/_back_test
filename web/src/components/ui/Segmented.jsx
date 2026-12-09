import React from 'react';

import { cx } from '../../lib/format';

// Choix exclusif compact (périodes, filtres). Défile horizontalement sur mobile.
export default function Segmented({ options, value, onChange, label, size = 'md', className }) {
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
              selected ? 'bg-surface text-ink shadow-card' : 'text-ink-soft hover:text-ink',
            )}
          >
            {option.label}
            {option.count !== undefined && <span className="num ml-1.5 text-ink-faint">{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
