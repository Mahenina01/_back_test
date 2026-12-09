import React from 'react';

import { cx } from '../../lib/format';
import Badge from '../ui/Badge';
import { equipmentRows } from './readingStatus';

export default function EquipmentStates({ reading, stale = false }) {
  return (
    <ul className="divide-y divide-line">
      {equipmentRows(reading).map((row) => (
        <li key={row.key} className="flex items-center justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="text-body text-ink">{row.label}</p>
            {row.detail && <p className="num text-caption text-ink-soft">{row.detail}</p>}
          </div>
          {row.state
            ? <Badge tone={stale ? 'idle' : row.state.tone} dot className={cx(stale && 'opacity-80')}>{row.state.label}</Badge>
            : <Badge tone="outline">Inconnu</Badge>}
        </li>
      ))}
    </ul>
  );
}
