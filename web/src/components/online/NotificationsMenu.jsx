import React from 'react';

import { Bell, BellOff } from 'lucide-react';
import { Link } from 'react-router-dom';

import { formatRelative } from '../../lib/format';
import { severityInfo } from '../../lib/severity';
import Badge from '../ui/Badge';
import Popover from '../ui/Popover';
import { useAlerts } from './AlertsContext';

export default function NotificationsMenu() {
  const { active, error } = useAlerts();
  return (
    <Popover
      label="Notifications"
      trigger={({ toggle, props }) => (
        <button type="button" onClick={toggle} {...props} className="relative rounded-control p-2 text-ink-soft hover:bg-surface-muted hover:text-ink">
          <Bell className="h-5 w-5" strokeWidth={1.8} />
          {active.length > 0 && (
            <span className="num absolute right-0.5 top-0.5 min-w-[1.125rem] rounded-full bg-crit px-1 text-center text-[10px] font-medium leading-[1.125rem] text-ink-inverse">
              {active.length > 99 ? '99+' : active.length}
            </span>
          )}
          <span className="sr-only">{active.length} alerte(s) active(s)</span>
        </button>
      )}
    >
      {({ close }) => (
        <div>
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-body font-semibold text-ink">Alertes actives</p>
            <Badge tone={active.length ? 'crit' : 'ok'} size="sm">{active.length ? `${active.length} active(s)` : 'Aucune'}</Badge>
          </div>
          {error && <p className="px-4 py-3 text-caption text-crit">{error}</p>}
          {!active.length && !error ? (
            <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-body text-ink-soft">
              <BellOff className="h-5 w-5" /> Aucune alerte active sur vos couveuses.
            </div>
          ) : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto">
              {active.slice(0, 8).map((alarm) => (
                <li key={alarm.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-body font-medium text-ink">{alarm.message}</p>
                    <Badge tone={severityInfo(alarm.severity).tone} size="sm">{severityInfo(alarm.severity).label}</Badge>
                  </div>
                  <p className="mt-0.5 text-caption text-ink-soft">{alarm.incubator_name} · {formatRelative(alarm.triggered_at)}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-line p-2">
            <Link to="/alertes" onClick={close} className="block rounded-control px-2 py-2 text-center text-body font-medium text-ink hover:bg-surface-muted">
              Voir toutes les alertes
            </Link>
          </div>
        </div>
      )}
    </Popover>
  );
}
