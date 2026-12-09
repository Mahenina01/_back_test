import React from 'react';

import { cx } from '../../lib/format';
import Badge from './Badge';

// Mesure principale : valeur très lisible, unité séparée, consigne et état.
// value = null -> « — » (aucune donnée), jamais une valeur par défaut.
export default function Metric({
  label, value, unit, icon: Icon, hint, status, size = 'md', muted = false, className, children,
}) {
  const hasValue = value !== null && value !== undefined && value !== '—';
  return (
    <div className={cx('rounded-card border border-line bg-surface p-4 shadow-card sm:p-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <p className="flex items-center gap-2 text-body font-medium text-ink-soft">
          {Icon && <Icon className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />}
          {label}
        </p>
        {status && <Badge tone={status.tone} dot size="sm">{status.label}</Badge>}
      </div>
      <p className={cx('num mt-3 flex items-baseline gap-1', size === 'lg' ? 'text-[2rem] leading-10 sm:text-metric-lg' : 'text-[1.5rem] leading-8 sm:text-metric', muted || !hasValue ? 'text-ink-faint' : 'text-ink')}>
        <span>{hasValue ? value : '—'}</span>
        {hasValue && unit && <span className="text-lead font-normal text-ink-soft">{unit}</span>}
      </p>
      {hint && <p className="mt-1 text-caption text-ink-soft">{hint}</p>}
      {children}
    </div>
  );
}
