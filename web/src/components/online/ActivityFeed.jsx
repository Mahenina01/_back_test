import React, { useState } from 'react';

import {
  Activity, ChevronDown, Egg, Fan, History, Power, RotateCw, ShieldAlert, Thermometer, Waves, Wifi,
} from 'lucide-react';

import { eventKind, eventTypeLabel, groupEvents } from '../../lib/activity';
import { cx, formatRelative } from '../../lib/format';
import { Card, Skeleton } from '../ui';

// Icône et couleur par famille d'entrée.
const KINDS = {
  fan: { icon: Fan, tone: 'bg-info-soft text-info' },
  water: { icon: Waves, tone: 'bg-info-soft text-info' },
  turn: { icon: RotateCw, tone: 'bg-brand-soft text-brand-strong' },
  power: { icon: Power, tone: 'bg-warn-soft text-warn' },
  setpoint: { icon: Thermometer, tone: 'bg-accent-soft text-accent-ink' },
  cycle: { icon: Egg, tone: 'bg-accent-soft text-accent-ink' },
  link: { icon: Wifi, tone: 'bg-ok-soft text-ok' },
  security: { icon: ShieldAlert, tone: 'bg-crit-soft text-crit' },
  other: { icon: Activity, tone: 'bg-surface-muted text-ink-soft' },
};

function Entry({ group, last }) {
  const [open, setOpen] = useState(false);
  const { icon: Icon, tone } = KINDS[eventKind(group.type, group.message)];
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {!last && <span className="absolute bottom-0 left-[13px] top-7 w-px bg-line" aria-hidden="true" />}
      <span className={cx('relative z-[1] flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full ring-4 ring-surface', tone)}>
        <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-body font-medium text-ink">
          <span className="min-w-0">{group.message}</span>
          {group.count > 1 && (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              className="num inline-flex items-center gap-0.5 rounded-full bg-surface-muted px-1.5 text-caption font-semibold text-ink-soft hover:bg-surface-sunken hover:text-ink"
            >
              ×{group.count}
              <ChevronDown className={cx('h-3 w-3 transition-transform', open && 'rotate-180')} aria-hidden="true" />
              <span className="sr-only">{open ? 'Masquer le détail' : 'Voir le détail'}</span>
            </button>
          )}
        </p>
        <p className="mt-0.5 truncate text-caption text-ink-soft">
          {group.incubator_name || eventTypeLabel(group.type)} · {formatRelative(group.timestamp)}
        </p>
        {open && (
          <ul className="mt-1.5 space-y-0.5 border-l border-line pl-2.5 text-caption text-ink-soft">
            {group.items.map((item) => <li key={item.id}>{formatRelative(item.timestamp)}</li>)}
          </ul>
        )}
      </div>
    </li>
  );
}

// Journal de pilotage : entrées identiques regroupées, icône par type d'action.
export default function ActivityFeed({ events, limit = 6 }) {
  const groups = events ? groupEvents(events).slice(0, limit) : [];
  return (
    <Card title="Activité récente" icon={History} padding="none">
      {events === null ? (
        <div className="space-y-2 p-5"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /></div>
      ) : groups.length === 0 ? (
        <p className="px-4 py-4 text-body text-ink-soft sm:px-5">Aucune activité enregistrée.</p>
      ) : (
        <ol className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
          {groups.map((group, index) => <Entry key={group.key} group={group} last={index === groups.length - 1} />)}
        </ol>
      )}
    </Card>
  );
}
