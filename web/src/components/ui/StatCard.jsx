import React from 'react';

import { Link } from 'react-router-dom';

import { cx } from '../../lib/format';

const TONES = {
  brand: 'text-brand-strong bg-brand-soft/70',
  ok: 'text-ok bg-ok-soft',
  warn: 'text-warn bg-warn-soft',
  crit: 'text-crit bg-crit-soft',
  idle: 'text-ink-soft bg-surface-muted',
};

// Indicateur du tableau de bord (plateformes en ligne et hors ligne) :
// libellé, icône sur pastille colorée, grand chiffre, phrase d'explication.
export default function StatCard({
  label, value, icon: Icon, tone = 'idle', hint, to,
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-body font-medium text-ink">{label}</p>
        <span className={cx('flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-control', TONES[tone] || TONES.idle)}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
        </span>
      </div>
      <p className="num mt-3 text-metric text-ink">{value}</p>
      <p className="mt-1 truncate text-caption text-ink-soft" title={typeof hint === 'string' ? hint : undefined}>{hint}</p>
    </>
  );
  const className = 'block min-w-0 rounded-card border border-line bg-surface p-4 shadow-card sm:p-5';
  return to
    ? <Link to={to} className={cx(className, 'transition-colors hover:border-line-strong')}>{content}</Link>
    : <div className={className}>{content}</div>;
}
