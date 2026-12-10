import React, { useEffect, useMemo, useState } from 'react';

import {
  Clock, Cpu, Download, History, Layers, Pencil, Power, RotateCcw, RotateCw, Wrench,
} from 'lucide-react';

import { RoleBadge } from '../../components/online/IncubatorCard';
import HardwareCheck from '../../components/supervision/HardwareCheck';
import {
  Alert, Badge, Button, Card, CommandStatus, ConfirmDialog, ConnectionBadge, DataList, EmptyState, Field, notify, PageHeader, Segmented, Spinner, Toggle,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { useLiveData } from '../../context/LiveDataContext';
import { useCommands } from '../../hooks/useCommands';
import {
  formatDateTime, formatRelative, isNum,
} from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';
import { EVENT_TYPES, eventMessage, eventTypeLabel } from '../../lib/activity';


// Nom accepté par l'écran de la couveuse (server/validation.js isValidModuleName).
const MODULE_NAME_MAX_BYTES = 24;
const nameBytes = (value) => new TextEncoder().encode(value).length;

function MaintenanceAction({
  icon: Icon, title, children, action,
}) {
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-body font-semibold text-ink"><Icon className="h-4 w-4 flex-shrink-0 text-ink-soft" aria-hidden="true" /> {title}</p>
        <p className="mt-1 text-caption text-ink-soft">{children}</p>
      </div>
      <div className="flex-shrink-0">{action}</div>
    </div>
  );
}

function InfoRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-body text-ink-soft">{label}</dt>
      <dd className="min-w-0 truncate text-right text-body text-ink">{children}</dd>
    </div>
  );
}

export default function Parametres() {
  const { selectedIncubator, selectedIncubatorId, loadIncubators } = useIncubator();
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
  const [newName, setNewName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [confirm, setConfirm] = useState(null);

  useEffect(() => { setNewName(selectedIncubator?.nom ?? ''); }, [selectedIncubatorId, selectedIncubator?.nom]);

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

  const saveName = async (event) => {
    event.preventDefault();
    const name = newName.trim();
    setSavingName(true);
    try {
      const saved = await apiClient.putIncubator(selectedIncubatorId, { name });
      await loadIncubators(selectedIncubatorId);
      notify.success('Nom enregistré', saved?.command ? 'Il s’affichera aussi sur l’écran de la couveuse.' : undefined);
    } catch (err) {
      notify.error('Nom non enregistré', err.message);
    } finally {
      setSavingName(false);
    }
  };

  const runMaintenance = (kind) => {
    setConfirm(null);
    const label = kind === 'factory' ? 'Remise à l’état d’usine' : 'Redémarrage';
    send(kind, kind === 'factory' ? 'factory_reset' : 'reboot', 'go', { label }).catch(() => {});
  };

  const filteredEvents = useMemo(() => (events || []).filter((item) => eventType === 'all' || item.type === eventType), [events, eventType]);
  const exportEvents = () => {
    const csv = ['date;type;message;auteur', ...filteredEvents.map((item) => [item.timestamp, item.type, `"${eventMessage(item).replace(/"/g, '""')}"`, item.user].join(';'))].join('\n');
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
  const trimmedName = newName.trim();
  const nameTooLong = nameBytes(trimmedName) > MODULE_NAME_MAX_BYTES;
  const nameInvalid = trimmedName.length < 2 || /["\\]/.test(trimmedName);
  const unreachable = selectedIncubator.link !== 'online';
  const isMaster = selectedIncubator.device_role === 'master';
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
            {selectedIncubator.device_role === 'slave' && <InfoRow label="Relayée par son MASTER">Oui</InfoRow>}
            <InfoRow label="Version du logiciel de la couveuse"><span className="num">{selectedIncubator.fw_version ?? device?.fw_version ?? '—'}</span></InfoRow>
            <InfoRow label="Dernière communication">{formatRelative(selectedIncubator.last_seen_at ?? device?.last_seen_at)}</InfoRow>
          </dl>
        </Card>
        <Card title="Entretien" icon={Wrench} className="lg:col-span-2"
          description="Les mêmes actions que sur la page Système de la couveuse, à distance.">
          <div className="divide-y divide-line">
            <form onSubmit={saveName} className="pb-4">
              <p className="flex items-center gap-2 text-body font-semibold text-ink"><Pencil className="h-4 w-4 flex-shrink-0 text-ink-soft" aria-hidden="true" /> Nom de la couveuse</p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <input className="input-field" maxLength={40} value={newName} aria-label="Nom de la couveuse"
                    onChange={(event) => setNewName(event.target.value)} />
                  <p className={`mt-1 text-caption ${nameTooLong ? 'text-warn' : 'text-ink-soft'}`}>
                    {nameTooLong ? 'Trop long pour l’écran de la couveuse : il ne changera qu’ici. 24 lettres au plus pour l’écran.'
                      : 'Changé ici et sur l’écran de la couveuse (24 lettres au plus, sans guillemet).'}
                  </p>
                </div>
                <Button type="submit" variant="primary" loading={savingName}
                  disabled={nameInvalid || trimmedName === selectedIncubator.nom}>Enregistrer</Button>
              </div>
            </form>
            <MaintenanceAction icon={Power} title="Redémarrer"
              action={<Button loading={isBusy('reboot')} disabled={unreachable || isBusy('factory')} onClick={() => setConfirm('reboot')}>Redémarrer</Button>}>
              La couveuse redémarre (environ 10 secondes) et reprend la régulation avec ses réglages.
              {isMaster && ' Ses SLAVES restent en marche ; ils sont de nouveau visibles dès qu’elle est revenue.'}
            </MaintenanceAction>
            <MaintenanceAction icon={RotateCcw} title="Remise à l’état d’usine (formatage)"
              action={<Button variant="danger" loading={isBusy('factory')} disabled={unreachable || isBusy('reboot')} onClick={() => setConfirm('factory')}>Remettre à l’état d’usine</Button>}>
              Efface le rôle MASTER/SLAVE, le nom, le Wi-Fi, les réglages d’incubation, les alarmes et le journal des mesures.
              Elle ne sera plus visible à distance : il faudra la réinstaller sur place avec l’application.
            </MaintenanceAction>
          </div>
          {unreachable && <p className="mt-3 text-caption text-ink-soft">Couveuse injoignable pour le moment : redémarrage et remise à l’état d’usine sont possibles quand elle est en ligne.</p>}
          <CommandStatus command={commands.reboot ?? commands.factory} className="mt-3" />
        </Card>
      </div>

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} variant={confirm === 'factory' ? 'danger' : 'primary'}
        title={confirm === 'factory' ? `Remettre « ${selectedIncubator.nom} » à l’état d’usine ?` : `Redémarrer « ${selectedIncubator.nom} » ?`}
        confirmLabel={confirm === 'factory' ? 'Tout effacer' : 'Redémarrer'}
        message={confirm === 'factory'
          ? (isMaster
            ? 'Tous ses réglages sont effacés, elle quitte Internet et ses SLAVES perdent leur MASTER : il faudra la réinstaller sur place, puis rajouter les SLAVES avec l’assistant. Action définitive.'
            : 'Tous ses réglages sont effacés et elle quitte son MASTER : il faudra la réinstaller sur place avec l’assistant. Action définitive.')
          : 'La couveuse redémarre (environ 10 secondes) ; la régulation reprend avec ses réglages.'}
        onConfirm={() => runMaintenance(confirm)} />

      <HardwareCheck
        reading={reading ?? details?.data ?? null}
        readingAt={(reading ?? details?.data)?.timestamp}
        link={selectedIncubator.link}
        role={selectedIncubator.device_role}
        send={send}
        commands={commands}
        isBusy={isBusy}
        canTest={selectedIncubator.link === 'online'}
        onRefresh={() => apiClient.getLiveStatus(selectedIncubatorId).then(setDetails).catch(() => {})}
      />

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
              { key: 'type', header: 'Type', render: (row) => <Badge tone="outline" size="sm">{eventTypeLabel(row.type)}</Badge> },
              { key: 'message', header: 'Événement', render: (row) => eventMessage(row) },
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
