import React from 'react';

import { cx } from '../../lib/format';
import Badge from './Badge';

// Pastille colorée derrière l'icône à partir de la tablette ; sur téléphone,
// l'icône seule (sans fond) pour alléger les cartes.
const ICON_TONES = {
  ok: 'text-ok sm:bg-ok-soft',
  warn: 'text-warn sm:bg-warn-soft',
  crit: 'text-crit sm:bg-crit-soft',
  info: 'text-info sm:bg-info-soft',
  brand: 'text-brand-strong sm:bg-brand-soft/70',
  idle: 'text-brand-strong sm:bg-brand-soft/70',
};

// Mesure principale : valeur très lisible, unité séparée, consigne et état.
// value = null -> « — » (aucune donnée), jamais une valeur par défaut.
export default function Metric({
  label, value, unit, icon: Icon, hint, status, size = 'md', muted = false, className, children,
}) {
  const hasValue = value !== null && value !== undefined && value !== '—';
  return (
    <div className={cx('rounded-card border border-line bg-surface p-4 shadow-card sm:p-5', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-body font-medium text-ink">{label}</p>
        {Icon && (
          <span className={cx('flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-control sm:h-9 sm:w-9', ICON_TONES[status?.tone] || ICON_TONES.idle)}>
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
        )}
      </div>
      <p className={cx('num mt-3 flex items-baseline gap-1 font-semibold', size === 'lg' ? 'text-[2rem] leading-10 sm:text-metric-lg' : 'text-[1.5rem] leading-8 sm:text-metric', muted || !hasValue ? 'text-ink-faint' : 'text-ink')}>
        <span>{hasValue ? value : '—'}</span>
        {hasValue && unit && <span className="text-lead font-normal text-ink-soft">{unit}</span>}
      </p>
      {(status || hint) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          {status && <Badge tone={status.tone} dot size="sm">{status.label}</Badge>}
          {hint && <p className="text-caption text-ink-soft">{hint}</p>}
        </div>
      )}
      {children}
    </div>
  );
}
