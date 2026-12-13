import React from 'react';

import { Link } from 'react-router-dom';

import { cx } from '../../lib/format';

// Couleur sémantique : pastille d'icône et chiffre.
const TONES = {
  brand: { icon: 'text-brand-strong bg-brand-soft', value: 'text-ink' },
  ok: { icon: 'text-ok bg-ok-soft', value: 'text-ok' },
  warn: { icon: 'text-warn bg-warn-soft', value: 'text-warn' },
  crit: { icon: 'text-crit bg-crit-soft', value: 'text-crit' },
  idle: { icon: 'text-ink-soft bg-surface-muted', value: 'text-ink' },
};

// Indicateur du tableau de bord (plateformes en ligne et hors ligne) :
// libellé court en capitales, icône sur pastille teintée, grand chiffre coloré
// selon son sens, phrase d'explication. tone="crit" : liseré rouge à gauche et
// point qui pulse, pour qu'un problème se voie sans lire.
export default function StatCard({
  label, value, icon: Icon, tone = 'idle', hint, to,
}) {
  const colors = TONES[tone] || TONES.idle;
  const critical = tone === 'crit';
  const content = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-label uppercase text-ink-soft">
          {critical && (
            <span className="relative flex h-2 w-2 flex-shrink-0" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-crit opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-crit" />
            </span>
          )}
          <span className="truncate">{label}</span>
        </p>
        <span className={cx('flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-control', colors.icon)}>
          <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>
      <p className={cx('num mt-2 font-mono text-metric', colors.value)}>{value}</p>
      <p className="mt-1 truncate text-caption text-ink-soft" title={typeof hint === 'string' ? hint : undefined}>{hint}</p>
    </>
  );
  const className = cx(
    'relative block min-w-0 overflow-hidden rounded-card border bg-surface p-4 shadow-card sm:p-5',
    critical ? 'border-crit/30' : 'border-line',
  );
  const band = critical && <span className="absolute inset-y-0 left-0 w-1 bg-crit" aria-hidden="true" />;
  return to
    ? <Link to={to} className={cx(className, 'transition-colors hover:border-line-strong')}>{band}{content}</Link>
    : <div className={className}>{band}{content}</div>;
}
