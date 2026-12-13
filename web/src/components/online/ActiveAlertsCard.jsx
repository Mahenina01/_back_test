import React, { useState } from 'react';

import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';

import { cx, formatRelative } from '../../lib/format';
import { severityInfo } from '../../lib/severity';
import { apiClient } from '../../services/cloud/apiClient';
import { Badge, Button, Card, notify } from '../ui';
import { useAlerts } from './AlertsContext';

const BANDS = { crit: 'bg-crit', warn: 'bg-warn', idle: 'bg-idle' };

// Alertes actives du tableau de bord : liseré de gravité, couveuse cliquable,
// actions « Voir » et « Acquitter ».
export default function ActiveAlertsCard({ onOpenIncubator, limit = 5 }) {
  const { active, refresh } = useAlerts();
  const [busy, setBusy] = useState(null);

  const acknowledge = async (alarm) => {
    setBusy(alarm.id);
    try {
      await apiClient.resolveAlarm(alarm.incubator_id, alarm.id);
      await refresh();
      notify.success('Alerte acquittée', 'Elle réapparaîtra si la couveuse signale toujours le problème.');
    } catch (error) {
      notify.error('Impossible d’acquitter l’alerte', error.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title="Alertes actives"
      icon={AlertTriangle}
      padding="none"
      actions={<Link to="/alertes" className="text-caption font-medium text-ink-soft hover:text-ink">Tout voir</Link>}
    >
      {active.length === 0 ? (
        <div className="flex items-center gap-3 px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ok-soft text-ok"><CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></span>
          <div>
            <p className="text-body font-medium text-ink">Aucune alerte active</p>
            <p className="text-caption text-ink-soft">Tout fonctionne normalement.</p>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {active.slice(0, limit).map((alarm) => {
            const severity = severityInfo(alarm.severity);
            return (
              <li key={alarm.id} className="relative py-3 pl-5 pr-4 sm:pr-5">
                <span className={cx('absolute inset-y-2 left-0 w-1 rounded-r-full', BANDS[severity.tone] || BANDS.warn)} aria-hidden="true" />
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-body font-medium text-ink">{alarm.message}</p>
                  <Badge tone={severity.tone} size="sm">{severity.label}</Badge>
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-caption text-ink-soft">
                  {alarm.incubator_name && onOpenIncubator ? (
                    <button type="button" onClick={() => onOpenIncubator(alarm.incubator_id)} className="font-medium text-ink underline-offset-2 hover:underline">
                      {alarm.incubator_name}
                    </button>
                  ) : <span>{alarm.incubator_name}</span>}
                  <span aria-hidden="true">·</span>
                  <span>{formatRelative(alarm.triggered_at)}</span>
                </p>
                <div className="mt-2 flex gap-2">
                  <Button as={Link} to="/alertes" size="sm" variant="secondary">Voir</Button>
                  <Button size="sm" variant="ghost" loading={busy === alarm.id} onClick={() => acknowledge(alarm)}>Acquitter</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
