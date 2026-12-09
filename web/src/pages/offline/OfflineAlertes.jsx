import React, { useMemo, useState } from 'react';

import { BellOff, CheckCheck } from 'lucide-react';

import {
  Badge, Button, Card, DataList, EmptyState, PageHeader, Segmented,
} from '../../components/ui';
import { formatDateTime, formatRelative, shortId } from '../../lib/format';
import { severityInfo } from '../../lib/severity';
import { useLocal } from '../../services/local/LocalContext';

export default function OfflineAlertes() {
  const { alerts, known, modules, markSeen } = useLocal();
  const [filter, setFilter] = useState('active');
  // Noms des couveuses de tous les MASTER connus (les alertes ne sont pas filtrées par MASTER).
  const names = {
    ...Object.fromEntries(known.map((module) => [module.uid, module.alias || module.name])),
    ...Object.fromEntries(modules.map((module) => [module.uid, module.nom])),
  };
  const rows = useMemo(() => alerts
    .filter((alert) => (filter === 'active' ? !alert.endedAt : filter === 'ended' ? alert.endedAt : true))
    .sort((a, b) => (Boolean(a.endedAt) - Boolean(b.endedAt)) || severityInfo(a.severity).rank - severityInfo(b.severity).rank || b.startedAt - a.startedAt)
    .slice(0, 200), [alerts, filter]);
  const unseen = alerts.filter((alert) => !alert.seen).map((alert) => alert.id);
  const activeCount = alerts.filter((alert) => !alert.endedAt).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alertes"
        description="Détectées par cet appareil à partir des mesures des couveuses. Une alerte se clôt d’elle-même quand la couveuse signale le retour à la normale."
        actions={<Button icon={CheckCheck} onClick={() => markSeen(unseen)} disabled={!unseen.length}>Tout marquer comme vu</Button>}
      />
      <Segmented label="Filtre" value={filter} onChange={setFilter}
        options={[{ value: 'active', label: 'En cours', count: activeCount }, { value: 'ended', label: 'Terminées' }, { value: 'all', label: 'Toutes' }]} />
      <Card padding="none">
        <DataList
          caption="Alertes locales"
          mobileTitle={(row) => row.message}
          columns={[
            { key: 'sev', header: 'Gravité', render: (row) => <Badge tone={row.endedAt ? 'idle' : severityInfo(row.severity).tone} dot>{severityInfo(row.severity).label}</Badge> },
            { key: 'msg', header: 'Alerte', render: (row) => <span className={row.seen ? 'text-ink' : 'font-semibold text-ink'}>{row.message}</span>, mobile: false },
            { key: 'module', header: 'Couveuse', render: (row) => names[row.uid] ?? <span className="num">{shortId(row.uid)}</span> },
            { key: 'start', header: 'Début', render: (row) => <span title={formatDateTime(row.startedAt)}>{formatRelative(row.startedAt)}</span> },
            { key: 'state', header: 'État', render: (row) => (row.endedAt ? <span className="text-ink-soft">Terminée {formatRelative(row.endedAt)}</span> : <Badge tone="crit" size="sm">En cours</Badge>) },
          ]}
          rows={rows}
          onRowClick={(row) => markSeen([row.id])}
          empty={<EmptyState compact icon={BellOff} title={filter === 'active' ? 'Aucune alerte en cours' : 'Aucune alerte'} />}
        />
      </Card>
    </div>
  );
}
