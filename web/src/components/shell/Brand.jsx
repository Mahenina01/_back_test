import React from 'react';

import { cx } from '../../lib/format';
import ChickIcon from '../ChickIcon';

export default function Brand({ subtitle, collapsed = false, className }) {
  return (
    <div className={cx('flex min-w-0 items-center gap-2.5', className)}>
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-control bg-brand-soft">
        <ChickIcon className="h-6 w-6" />
      </span>
      {!collapsed && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-body font-semibold text-ink">Smart Incubator</span>
          {subtitle && <span className="block truncate text-caption text-ink-soft">{subtitle}</span>}
        </span>
      )}
    </div>
  );
}
