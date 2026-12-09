import React from 'react';

import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';

import { formatRelative } from '../lib/format';
import { Badge, Card } from './ui';

// Alertes récentes d'une couveuse (pages Historique en ligne et hors ligne).
// alerts : [{ id, message, at, active }], les plus récentes d'abord.
export default function RecentAlertsCard({ alerts, allTo, limit = 6 }) {
  return (
    <Card
      title="Alertes récentes"
      icon={AlertTriangle}
      padding="none"
      actions={<Link to={allTo} className="text-body font-medium text-ink-soft hover:text-ink">Toutes</Link>}
    >
      {alerts === null ? (
        <p className="px-4 pb-4 pt-3 text-body text-ink-soft sm:px-5">Chargement…</p>
      ) : alerts.length === 0 ? (
        <div className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
          <p className="text-body text-ink-soft">Aucune alerte enregistrée pour cette couveuse.</p>
          <Badge tone="ok" className="mt-2">Tout fonctionne normalement</Badge>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {alerts.slice(0, limit).map((alert) => (
            <li key={alert.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <p className="truncate text-body text-ink">{alert.message}</p>
                <p className="text-caption text-ink-soft">{formatRelative(alert.at)}</p>
              </div>
              <Badge tone={alert.active ? 'crit' : 'idle'} dot>{alert.active ? 'Active' : 'Résolue'}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
