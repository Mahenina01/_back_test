import React from 'react';

import { Loader2 } from 'lucide-react';

import { cx } from '../../lib/format';

export default function Spinner({ label = 'Chargement…', className, inline = false }) {
  return (
    <div role="status" aria-live="polite" className={cx('flex items-center justify-center gap-2 text-body text-ink-soft', !inline && 'py-12', className)}>
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={cx('animate-pulse rounded-control bg-surface-sunken', className)} aria-hidden="true" />;
}
