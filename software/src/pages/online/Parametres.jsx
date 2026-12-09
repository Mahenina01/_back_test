import React, { useEffect, useMemo, useState } from 'react';

import { Clock, Cpu, Download, History, Layers, RotateCw } from 'lucide-react';

import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Alert, Badge, Button, Card, CommandStatus, ConnectionBadge, DataList, EmptyState, Field, notify, PageHeader, Segmented, Spinner, Toggle,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { useLiveData } from '../../context/LiveDataContext';
import { useCommands } from '../../hooks/useCommands';
import {
  formatDateTime, formatMac, formatRelative, isNum,
} from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';

const EVENT_TYPES = { cycle: 'Incubation', commande: 'Commande', consigne: 'Consigne', incubateur: 'Couveuse', module: 'Module' };

function InfoRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-body text-ink-soft">{label}</dt>
      <dd className="min-w-0 truncate text-right text-body text-ink">{children}</dd>
    </div>
  );
}

export default function Parametres() {
  const { selectedIncubator, selectedIncubatorId } = useIncubator();
  const { derniereMesure } = useLiveData();
  const { commands, send, isBusy } = useCommands(selectedIncubatorId);
  const reading = derniereMesure?.data;
  const [autoTurn, setAutoTurn] = useState(null);
  const [savingTurn, setSavingTurn] = useState(false);
  const [details, setDetails] = useState(null);
  const [events, setEvents] = useState(null);
  const [eventType, setEventType] = useState('all');
  const [syncing, setSyncing] = useState(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!selectedIncubatorId) return undefined;
    let alive = true;
    setAutoTurn(null); setEvents(null); setDetails(null);
    apiClient.getAutoTurnSettings(selectedIncubatorId).then((settings) => alive && setAutoTurn(settings)).catch(() => alive && setAutoTurn({ enabled: true, frequency_hours: 3, unavailable: true }));
    apiClient.getEvents(selectedIncubatorId).then((data) => alive && setEvents(data)).catch(() => alive && setEvents([]));
    apiClient.getLiveStatus(selectedIncubatorId).then((data) => alive && setDetails(data)).catch(() => {});
    return () => { alive = false; };
  }, [selectedIncubatorId]);

  const saveAutoTurn = async (event) => {
    event.preventDefault();
    setSavingTurn(true);
    try {
      const saved = await apiClient.updateAutoTurnSettings(selectedIncubatorId, { enabled: autoTurn.enabled, frequency_hours: Number(autoTurn.frequency_hours) });
      setAutoTurn(saved);
      notify.success('Retournement automatique enregistré', saved.queued ? 'Transmis au module : la valeur appliquée s’affichera après confirmation.' : 'Aucun module associé : il sera appliqué à l’association.');
    } catch (err) {
      notify.error('Enregistrement impossible', err.message);
    } finally {
      setSavingTurn(false);
    }
  };

  const syncClock = async () => {
    setSyncing({ status: 'pending' });
    try {
      const command = await apiClient.syncNtp(selectedIncubatorId);
      await apiClient.waitForCommand(selectedIncubatorId, command, { onProgress: (current) => setSyncing({ status: current.status }) });
      setSyncing({ status: 'acknowledged' });
      notify.success('Horloge synchronisée', 'Heure du serveur appliquée par le module.');
    } catch (err) {
      setSyncing({ status: 'failed', error: err.message });
    }
  };

  const filteredEvents = useMemo(() => (events || []).filter((item) => eventType === 'all' || item.type === eventType), [events, eventType]);
  const exportEvents = () => {
    const csv = ['date;type;message;auteur', ...filteredEvents.map((item) => [item.timestamp, item.type, `"${String(item.message).replace(/"/g, '""')}"`, item.user].join(';'))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: `journal_${selectedIncubator?.nom ?? 'couveuse'}.csv` }).click();
    URL.revokeObjectURL(url);
  };

  if (!selectedIncubator) return <Card><EmptyState title="Aucune couveuse sélectionnée" /></Card>;
  const disabled = selectedIncubator.link === 'no_device';
  const device = details?.device;
  const deviceTime = isNum(reading?.device_time) ? reading.device_time * 1000 : null;
  const clockDrift = deviceTime && reading?.timestamp ? Math.round((deviceTime - new Date(reading.timestamp).getTime()) / 1000) : null;
  const appliedTurn = reading?.turn_auto === undefined ? null : reading.turn_auto ? `Automatique, toutes les ${reading.turn_interval_h} h` : 'Désactivé';
  const turnPending = autoTurn && reading?.turn_auto !== undefined && (reading.turn_auto !== autoTurn.enabled || (autoTurn.enabled && reading.turn_interval_h !== Number(autoTurn.frequency_hours)));

  return (
    <div className="space-y-6">
      <PageHeader title="Paramètres" description={`Réglages de « ${selectedIncubator.nom} » et informations de son module.`} />
      {disabled && <Alert tone="warn" title="Aucun module associé">Les réglages seront enregistrés mais appliqués uniquement après l’association d’un module.</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Retournement automatique" icon={RotateCw}>
          {!autoTurn ? <Spinner inline /> : (
            <form onSubmit={saveAutoTurn} className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-body font-medium text-ink">Activer le retournement automatique</p>
                  <p className="text-caption text-ink-soft">Le module bascule le plateau à intervalle régulier.</p>
                </div>
                <Toggle label="Retournement automatique" checked={autoTurn.enabled} onChange={(enabled) => setAutoTurn({ ...autoTurn, enabled })} />
              </div>
              <Field label="Intervalle entre deux retournements" hint="Entre 1 et 24 heures.">
                <div className="flex items-center gap-2">
                  <input type="number" min={1} max={24} className="input-field num w-28" value={autoTurn.frequency_hours} disabled={!autoTurn.enabled}
                    onChange={(event) => setAutoTurn({ ...autoTurn, frequency_hours: event.target.value })} />
                  <span className="text-body text-ink-soft">heures</span>
                </div>
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <p className="text-caption text-ink-soft">
                  Appliqué par le module : <span className="text-ink">{appliedTurn ?? 'inconnu'}</span>
                  {turnPending && <Badge tone="warn" size="sm" className="ml-2">En attente d’application</Badge>}
                </p>
                <Button type="submit" variant="primary" loading={savingTurn}>Enregistrer</Button>
              </div>
            </form>
          )}
        </Card>

        <Card title="Phases automatiques" icon={Layers}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-body font-medium text-ink">Consignes pilotées par le profil d’incubation</p>
              <p className="text-caption text-ink-soft">Le module ajuste lui-même température et humidité selon le jour d’incubation. Les consignes manuelles sont alors refusées.</p>
            </div>
            <Toggle label="Phases automatiques" checked={Boolean(reading?.phase_auto)} pending={isBusy('phase')} disabled={disabled}
              onChange={(next) => send('phase', 'phase_auto', next ? 'on' : 'off', { label: 'Phases automatiques' }).catch(() => {})} />
          </div>
          <CommandStatus command={commands.phase} className="mt-3" />
          <p className="mt-3 text-caption text-ink-soft">État confirmé : {reading?.phase_auto === undefined ? 'inconnu' : reading.phase_auto ? `actives (phase ${reading.phase ?? '?'})` : 'désactivées'}</p>
        </Card>

        <Card title="Horloge du module" icon={Clock}>
          <dl className="divide-y divide-line">
            <InfoRow label="Heure de cet appareil"><span className="num">{new Date(now).toLocaleTimeString('fr-FR')}</span></InfoRow>
            <InfoRow label="Heure du module (dernière mesure)"><span className="num">{deviceTime ? formatDateTime(deviceTime) : 'inconnue'}</span></InfoRow>
            <InfoRow label="Écart avec le serveur">
              {clockDrift === null ? '—' : Math.abs(clockDrift) <= 5 ? <Badge tone="ok" dot>À l’heure</Badge> : <Badge tone="warn" dot>{clockDrift > 0 ? '+' : ''}{clockDrift} s</Badge>}
            </InfoRow>
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button onClick={syncClock} loading={syncing && !['acknowledged', 'failed'].includes(syncing.status)} disabled={disabled}>Synchroniser l’heure</Button>
            <CommandStatus command={syncing} compact />
          </div>
        </Card>

        <Card title="Module associé" icon={Cpu}>
          <dl className="divide-y divide-line">
            <InfoRow label="Liaison"><ConnectionBadge link={selectedIncubator.link} /></InfoRow>
            <InfoRow label="Rôle"><RoleBadge role={selectedIncubator.device_role} size="md" />{!selectedIncubator.device_role && '—'}</InfoRow>
            <InfoRow label="Adresse matérielle"><span className="num">{formatMac(selectedIncubator.hardware_id)}</span></InfoRow>
            {selectedIncubator.device_role === 'slave' && <InfoRow label="Relayé par le MASTER"><span className="num">{formatMac(selectedIncubator.gateway_hardware_id ?? device?.gateway_hardware_id)}</span></InfoRow>}
            <InfoRow label="Version du firmware"><span className="num">{selectedIncubator.fw_version ?? device?.fw_version ?? '—'}</span></InfoRow>
            <InfoRow label="Dernière communication">{formatRelative(selectedIncubator.last_seen_at ?? device?.last_seen_at)}</InfoRow>
          </dl>
        </Card>
      </div>

      <Card
        title="Journal d’événements"
        icon={History}
        padding="none"
        actions={<Button size="sm" icon={Download} onClick={exportEvents} disabled={!filteredEvents.length}>Exporter</Button>}
      >
        <div className="px-4 pb-3 sm:px-5">
          <Segmented size="sm" label="Type d’événement" value={eventType} onChange={setEventType}
            options={[{ value: 'all', label: 'Tous' }, ...Object.entries(EVENT_TYPES).map(([value, label]) => ({ value, label }))]} />
        </div>
        {events === null ? <Spinner /> : (
          <DataList
            caption="Journal d’événements"
            columns={[
              { key: 'date', header: 'Date', render: (row) => <span className="num whitespace-nowrap">{formatDateTime(row.timestamp)}</span> },
              { key: 'type', header: 'Type', render: (row) => <Badge tone="outline" size="sm">{EVENT_TYPES[row.type] ?? row.type}</Badge> },
              { key: 'message', header: 'Événement', render: (row) => row.message },
              { key: 'user', header: 'Auteur', render: (row) => <span className="text-ink-soft">{row.user}</span> },
            ]}
            rows={filteredEvents.slice(0, 100)}
            empty={<EmptyState compact icon={History} title="Aucun événement" />}
          />
        )}
      </Card>
    </div>
  );
}
