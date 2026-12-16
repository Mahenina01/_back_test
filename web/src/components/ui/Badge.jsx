import React from 'react';

import { cx } from '../../lib/format';

const TONES = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  crit: 'bg-crit-soft text-crit',
  idle: 'bg-idle-soft text-idle',
  info: 'bg-info-soft text-info',
  brand: 'bg-brand-light text-brand-ink font-semibold',
  outline: 'border border-line-strong text-ink-soft',
};
const DOTS = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit', idle: 'bg-idle', info: 'bg-info', brand: 'bg-brand-strong', outline: 'bg-ink-faint' };

// Badge : la couleur est toujours accompagnée d'un libellé (et d'un point).
export default function Badge({ tone = 'idle', dot = false, pulse = false, icon: Icon, size = 'md', className, children, ...props }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium',
        size === 'sm' ? 'px-2 py-0.5 text-[11px] leading-4' : 'px-2.5 py-0.5 text-caption',
        TONES[tone] || TONES.idle,
        className,
      )}
      {...props}
    >
      {dot && (
        <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
          {pulse && <span className={cx('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', DOTS[tone])} />}
          <span className={cx('relative inline-flex h-1.5 w-1.5 rounded-full', DOTS[tone])} />
        </span>
      )}
      {Icon && <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />}
      {children}
    </span>
  );
}
