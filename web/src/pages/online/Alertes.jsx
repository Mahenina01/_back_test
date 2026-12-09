import React, { useMemo, useState } from 'react';

import { BellOff, CheckCircle2, RefreshCw } from 'lucide-react';

import { useAlerts } from '../../components/online/AlertsContext';
import {
  Alert, Badge, Button, Card, ConfirmDialog, DataList, EmptyState, notify, PageHeader, Segmented, Spinner,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { formatDateTime, formatRelative } from '../../lib/format';
import { severityInfo } from '../../lib/severity';
import { apiClient } from '../../services/cloud/apiClient';

function duration(from, to) {
  const minutes = Math.round((new Date(to) - new Date(from)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return '—';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
  return `${Math.floor(minutes / 1440)} j ${Math.floor((minutes % 1440) / 60)} h`;
}

export default function Alertes() {
  const { alarms, refresh, loaded, error } = useAlerts();
  const { incubators } = useIncubator();
  const [status, setStatus] = useState('active');
  const [incubatorId, setIncubatorId] = useState('all');
  const [resolving, setResolving] = useState(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => alarms
    .filter((alarm) => (status === 'all' ? true : status === 'active' ? alarm.active : !alarm.active))
    .filter((alarm) => incubatorId === 'all' || alarm.incubator_id === incubatorId)
    .sort((a, b) => (Number(b.active) - Number(a.active)) || severityInfo(a.severity).rank - severityInfo(b.severity).rank
      || new Date(b.triggered_at) - new Date(a.triggered_at)), [alarms, status, incubatorId]);
  const activeCount = alarms.filter((alarm) => alarm.active).length;

  const resolve = async () => {
    setBusy(true);
    try {
      await apiClient.resolveAlarm(resolving.incubator_id, resolving.id);
      await refresh();
      notify.success('Alerte marquée comme résolue', 'Elle réapparaîtra si le module signale toujours le problème.');
      setResolving(null);
    } catch (err) {
      notify.error('Impossible de résoudre l’alerte', err.message);
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: 'severity', header: 'Gravité', render: (row) => <Badge tone={row.active ? severityInfo(row.severity).tone : 'idle'} dot>{severityInfo(row.severity).label}</Badge> },
    { key: 'message', header: 'Alerte', mobile: false, render: (row) => <span className="font-medium text-ink">{row.message}</span> },
    { key: 'incubator', header: 'Couveuse', render: (row) => row.incubator_name },
    { key: 'since', header: 'Déclenchée', render: (row) => <span title={formatDateTime(row.triggered_at)}>{formatRelative(row.triggered_at)}</span> },
    { key: 'state', header: 'État', render: (row) => (row.active
      ? <Badge tone="crit">Active depuis {duration(row.triggered_at, Date.now())}</Badge>
      : <span className="text-ink-soft">Résolue{row.resolved_at ? ` après ${duration(row.triggered_at, row.resolved_at)}` : ''}</span>) },
    { key: 'action', header: <span className="sr-only">Action</span>, className: 'text-right', mobile: false, render: (row) => (row.active
      ? <Button size="sm" variant="ghost" icon={CheckCircle2} onClick={(event) => { event.stopPropagation(); setResolving(row); }}>Résoudre</Button>
      : null) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alertes et notifications"
        description="Alarmes signalées par les modules de toutes vos couveuses. Une alerte se résout automatiquement dès que le module ne signale plus le problème."
        actions={<Button icon={RefreshCw} onClick={refresh}>Actualiser</Button>}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segmented
          label="Filtrer par état"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'active', label: 'Actives', count: activeCount },
            { value: 'resolved', label: 'Résolues', count: alarms.length - activeCount },
            { value: 'all', label: 'Toutes', count: alarms.length },
          ]}
        />
        <select aria-label="Filtrer par couveuse" className="input-field sm:w-64" value={incubatorId} onChange={(event) => setIncubatorId(event.target.value)}>
          <option value="all">Toutes les couveuses</option>
          {incubators.map((incubator) => <option key={incubator.id} value={incubator.id}>{incubator.nom}</option>)}
        </select>
      </div>
      {error && <Alert tone="crit" title="Alertes indisponibles">{error}</Alert>}
      <Card padding="none">
        {!loaded ? <Spinner /> : (
          <DataList
            caption="Alertes"
            columns={columns}
            rows={filtered}
            mobileTitle={(row) => (
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium text-ink">{row.message}</p>
                {row.active && <Button size="sm" variant="ghost" onClick={() => setResolving(row)}>Résoudre</Button>}
              </div>
            )}
            empty={(
              <EmptyState
                icon={status === 'active' ? CheckCircle2 : BellOff}
                title={status === 'active' ? 'Aucune alerte active' : 'Aucune alerte'}
                description={status === 'active' ? 'Toutes vos couveuses fonctionnent normalement.' : 'Aucune alerte ne correspond à ces filtres.'}
              />
            )}
          />
        )}
      </Card>
      <ConfirmDialog
        open={Boolean(resolving)}
        onClose={() => setResolving(null)}
        onConfirm={resolve}
        loading={busy}
        variant="primary"
        title="Marquer l’alerte comme résolue ?"
        message={`« ${resolving?.message ?? ''} » sur ${resolving?.incubator_name ?? ''}. Si le module signale toujours ce problème, l’alerte sera recréée à la prochaine synchronisation.`}
        confirmLabel="Marquer comme résolue"
      />
    </div>
  );
}
