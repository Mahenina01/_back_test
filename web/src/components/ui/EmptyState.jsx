import React from 'react';

import { cx } from '../../lib/format';

export default function EmptyState({ icon: Icon, title, description, action, compact = false, className }) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center', compact ? 'py-6' : 'py-12', className)}>
      {Icon && (
        <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface-muted text-ink-soft">
          <Icon className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
        </span>
      )}
      <p className="text-lead font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-body text-ink-soft">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
