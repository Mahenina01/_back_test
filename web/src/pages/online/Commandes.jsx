import React, { useEffect, useState } from 'react';

import {
  CalendarClock, Droplets, Fan, History, Lightbulb, Plus, RotateCw, Thermometer, Trash2, Waves,
} from 'lucide-react';

import {
  Alert, Badge, Button, Card, CommandStatus, ConfirmDialog, DataList, EmptyState, Field, notify, PageHeader, Segmented, Toggle,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { useLiveData } from '../../context/LiveDataContext';
import { useMqtt } from '../../context/MqttContext';
import Setpoint from '../../components/supervision/Setpoint';
import { useCommands } from '../../hooks/useCommands';
import { lastFanCommand, useFanMode } from '../../hooks/useFanMode';
import { formatDateTime, formatRelative } from '../../lib/format';
import { apiClient, COMMAND_STATUS_LABELS } from '../../services/cloud/apiClient';

const ACTUATOR_LABELS = {
  temp_setpoint: 'Consigne de température', hum_setpoint: 'Consigne d’humidité', pump: 'Pompe à eau',
  mixing_fan: 'Ventilateur de brassage', turning_motor: 'Retournement manuel', debug_led: 'Voyant de la couveuse',
  turn_auto: 'Retournement automatique', turn_interval: 'Intervalle de retournement', phase_auto: 'Phases automatiques',
  set_time: 'Synchronisation de l’horloge', reboot: 'Redémarrage', factory_reset: 'Remise à l’état d’usine',
  set_name: 'Nom de la couveuse', cycle: 'Début de l’incubation',
  profile: 'Profil d’incubation', profile_name: 'Nom du profil', hw_test: 'Test du matériel',
};
const STATUS_TONES = { pending: 'idle', delivered: 'info', received: 'info', executing: 'info', acknowledged: 'ok', failed: 'crit', expired: 'warn' };
const ACTION_LABELS = { on: 'Marche', off: 'Arrêt', auto: 'Automatique', trigger: 'Déclencher' };

function CommandHistory({ incubatorId, refreshKey }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (!incubatorId || USE_MOCKS) { setItems([]); return undefined; }
    let alive = true;
    const load = () => apiClient.getCommands(incubatorId).then((data) => alive && setItems(data)).catch(() => alive && setItems([]));
    load();
    const timer = setInterval(load, 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [incubatorId, refreshKey]);
  return (
    <Card title="Historique des commandes" icon={History} padding="none" description="50 dernières commandes et leur état réel.">
      <DataList
        caption="Historique des commandes"
        columns={[
          { key: 'cmd', header: 'Commande', render: (row) => <span className="font-medium">{ACTUATOR_LABELS[row.actuator] ?? row.actuator}</span> },
          { key: 'value', header: 'Valeur', render: (row) => <span className="num">{['set_time', 'reboot', 'factory_reset', 'cycle', 'profile'].includes(row.actuator) ? '—' : ACTION_LABELS[row.action] ?? row.action}</span> },
          { key: 'status', header: 'État', render: (row) => <Badge tone={STATUS_TONES[row.status] ?? 'idle'} dot title={row.status_detail || undefined}>{COMMAND_STATUS_LABELS[row.status] ?? row.status}</Badge> },
          { key: 'detail', header: 'Détail', render: (row) => <span className="text-ink-soft">{row.status_detail || '—'}</span> },
          { key: 'date', header: 'Envoyée', render: (row) => <span title={formatDateTime(row.created_at)}>{formatRelative(row.created_at)}</span> },
        ]}
        rows={items || []}
        empty={<EmptyState compact icon={History} title={items === null ? 'Chargement…' : 'Aucune commande envoyée'} />}
      />
    </Card>
  );
}

const USE_MOCKS = import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true';

export default function Commandes() {
  const { selectedIncubator, selectedIncubatorId } = useIncubator();
  const { derniereMesure, directEsp32 } = useLiveData();
  const { connected: brokerConnected, deviceStatus, debugLedState: mqttLedState, publishDebugLed } = useMqtt();
  // Commande directe seulement si la couveuse elle-meme est reliee a MQTT ;
  // sinon (synchronisation avec le serveur active) la commande passe par le MASTER.
  const mqttConnected = brokerConnected && deviceStatus === 'online';
  const { commands, send, isBusy } = useCommands(selectedIncubatorId);
  const [confirm, setConfirm] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [newDate, setNewDate] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const [ledBusy, setLedBusy] = useState(false);

  const reading = derniereMesure?.data;
  const link = selectedIncubator?.link;
  const disabled = !selectedIncubatorId || directEsp32 || link === 'no_device';
  // Mode du ventilateur : signalé par la couveuse, sinon dernier mode confirmé (historique du serveur).
  const [fanHistory, setFanHistory] = useState(null);
  const fanStatus = commands.fan?.status;
  useEffect(() => {
    setFanHistory(null);
    if (USE_MOCKS || !selectedIncubatorId) return undefined;
    let alive = true;
    apiClient.getCommands(selectedIncubatorId).then((rows) => alive && setFanHistory(lastFanCommand(rows))).catch(() => {});
    return () => { alive = false; };
  }, [selectedIncubatorId, fanStatus === 'acknowledged']);
  const fan = useFanMode(reading, commands.fan, {
    storageKey: selectedIncubatorId ? `fan_mode_${selectedIncubatorId}` : null,
    fallback: fanHistory,
  });

  useEffect(() => {
    let alive = true;
    setSchedules([]);
    if (USE_MOCKS || !selectedIncubatorId) return undefined;
    apiClient.getTurningSchedules(selectedIncubatorId)
      .then((items) => { if (alive) setSchedules(items.filter((item) => item.status === 'pending').map((item) => ({ id: item.id, date: item.scheduled_at }))); })
      .catch((err) => { if (alive) setScheduleError(err.message || 'Programmation indisponible.'); });
    return () => { alive = false; };
  }, [selectedIncubatorId]);

  const run = (key, actuator, action, label) => send(key, actuator, action, { label }).catch(() => {});

  const addSchedule = async (event) => {
    event.preventDefault();
    const date = new Date(newDate);
    if (!newDate || Number.isNaN(date.getTime())) { setScheduleError('Choisissez une date et une heure.'); return; }
    if (date.getTime() <= Date.now()) { setScheduleError('La date doit être dans le futur.'); return; }
    try {
      const schedule = await apiClient.postTurningSchedule(selectedIncubatorId, date.toISOString());
      setSchedules((current) => [...current, { id: schedule.id, date: schedule.scheduled_at }].sort((a, b) => new Date(a.date) - new Date(b.date)));
      setNewDate('');
      setScheduleError('');
      notify.success('Retournement programmé', formatDateTime(schedule.scheduled_at));
    } catch (err) {
      setScheduleError(err.message || 'Programmation impossible.');
    }
  };
  const removeSchedule = async (id) => {
    try {
      await apiClient.deleteTurningSchedule(selectedIncubatorId, id);
      setSchedules((current) => current.filter((item) => item.id !== id));
    } catch (err) {
      notify.error('Suppression impossible', err.message);
    }
  };

  const toggleLed = async (next) => {
    if (!mqttConnected) { run('led', 'debug_led', next ? 'on' : 'off', 'Voyant de la couveuse'); return; }
    setLedBusy(true);
    try { await publishDebugLed(next ? 'on' : 'off'); notify.success('Voyant de la couveuse', 'Confirmée par la couveuse.'); } catch (err) { notify.error('Voyant de la couveuse', err.message); } finally { setLedBusy(false); }
  };

  const ledState = mqttLedState !== null && mqttConnected ? mqttLedState : reading?.debug_led_on;
  const minDate = new Date(Date.now() + 60000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commandes"
        description="Chaque commande passe par le MASTER puis le module. Un état n'est affiché comme appliqué qu'après confirmation du module."
      />
      {directEsp32 && <Alert tone="info" title="Connexion directe en lecture seule">Les commandes passent uniquement par la plateforme en ligne.</Alert>}
      {link === 'no_device' && <Alert tone="warn" title="Aucun module associé">Associez un module à cette couveuse dans Équipements pour la piloter.</Alert>}
      {link && link !== 'online' && link !== 'no_device' && (
        <Alert tone="warn" title="Couveuse injoignable pour le moment">
          Les commandes envoyées restent en attente et seront transmises au retour de la liaison ; le retournement et la pompe expirent après 5 minutes pour ne jamais s'exécuter en retard.
        </Alert>
      )}

      <Card title="Consignes" description="Refusées par le module si les phases automatiques du profil sont actives.">
        <div className="grid gap-4 md:grid-cols-2">
          <Setpoint label="Température cible" icon={Thermometer} unit="°C" min={30} max={40} step={0.1} digits={1} current={reading?.target_temperature}
            onApply={(value) => run('temp', 'temp_setpoint', value, 'Consigne de température')} command={commands.temp} busy={isBusy('temp')} disabled={disabled} />
          <Setpoint label="Humidité cible" icon={Droplets} unit="%" min={30} max={90} step={1} digits={0} current={reading?.target_humidity}
            onApply={(value) => run('hum', 'hum_setpoint', value, 'Consigne d’humidité')} command={commands.hum} busy={isBusy('hum')} disabled={disabled} />
        </div>
      </Card>

      <Card title="Équipements" description="État confirmé par le module ; le changement n'apparaît qu'une fois appliqué.">
        <ul className="divide-y divide-line">
          <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-2 text-body font-medium text-ink"><Waves className="h-4 w-4 text-ink-soft" /> Pompe à eau</p>
              <p className="text-caption text-ink-soft">Remplissage manuel du réservoir d'humidification.</p>
              <CommandStatus command={commands.pump} className="mt-2" compact />
            </div>
            <div className="flex items-center gap-3">
              <Badge tone={reading?.pump_on ? 'ok' : 'idle'} dot>{reading?.pump_on === undefined ? 'Inconnu' : reading.pump_on ? 'En marche' : 'Arrêtée'}</Badge>
              <Toggle label="Pompe à eau" checked={Boolean(reading?.pump_on)} pending={isBusy('pump')} disabled={disabled}
                onChange={(next) => setConfirm({ key: 'pump', actuator: 'pump', action: next ? 'on' : 'off', label: next ? 'Démarrer la pompe' : 'Arrêter la pompe', message: next ? 'La pompe va remplir le réservoir. Vérifiez qu’il peut recevoir de l’eau.' : 'La pompe sera arrêtée.' })} />
            </div>
          </li>
          <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-2 text-body font-medium text-ink"><Fan className="h-4 w-4 text-ink-soft" /> Ventilateur de brassage</p>
              <p className="text-caption text-ink-soft">Actuellement : {reading?.mixing_fan_on === undefined ? 'inconnu' : reading.mixing_fan_on ? 'en marche' : 'arrêté'}</p>
              <CommandStatus command={commands.fan} className="mt-2" compact />
            </div>
            <Segmented label="Mode du ventilateur" size="sm" tone="strong" value={fan.value}
              onChange={(value) => { if (value === fan.value || disabled) return; fan.choose(value); run('fan', 'mixing_fan', value, 'Ventilateur de brassage'); }}
              options={[{ value: 'auto', label: 'Automatique' }, { value: 'on', label: 'Marche' }, { value: 'off', label: 'Arrêt' }]} />
          </li>
          <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-2 text-body font-medium text-ink"><RotateCw className="h-4 w-4 text-ink-soft" /> Retournement manuel</p>
              <p className="text-caption text-ink-soft">{reading?.motor_fault ? 'Défaut moteur signalé : vérifiez le plateau.' : 'Bascule le plateau une fois. Exécuté lorsque le moteur atteint sa butée.'}</p>
              <CommandStatus command={commands.turn} className="mt-2" compact />
            </div>
            <Button icon={RotateCw} loading={isBusy('turn')} disabled={disabled}
              onClick={() => setConfirm({ key: 'turn', actuator: 'turning_motor', action: 'trigger', label: 'Retourner les œufs', message: 'Le plateau va basculer une fois.' })}>
              Retourner
            </Button>
          </li>
          <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-2 text-body font-medium text-ink"><Lightbulb className="h-4 w-4 text-ink-soft" /> Voyant de la couveuse</p>
              <p className="text-caption text-ink-soft">{mqttConnected ? 'Commande directe.' : 'Commande transmise par le MASTER.'}</p>
              <CommandStatus command={commands.led} className="mt-2" compact />
            </div>
            <Toggle label="Voyant de la couveuse" checked={Boolean(ledState)} pending={ledBusy || isBusy('led')} disabled={disabled && !mqttConnected} onChange={toggleLed} />
          </li>
        </ul>
      </Card>

      <Card title="Retournements programmés" icon={CalendarClock} description="Retournements ponctuels en plus du cycle automatique.">
        <form onSubmit={addSchedule} className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <Field className="sm:w-72" error={scheduleError} label={<span className="sr-only">Date et heure</span>}>
            <input type="datetime-local" className="input-field" min={minDate} value={newDate} onChange={(event) => setNewDate(event.target.value)} disabled={disabled} />
          </Field>
          <Button type="submit" icon={Plus} disabled={disabled}>Programmer</Button>
        </form>
        {schedules.length === 0 ? (
          <EmptyState compact icon={CalendarClock} title="Aucun retournement programmé" />
        ) : (
          <ul className="mt-4 divide-y divide-line rounded-card border border-line">
            {schedules.map((schedule, index) => (
              <li key={schedule.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="num text-body text-ink">{formatDateTime(schedule.date)}</span>
                <span className="flex items-center gap-2">
                  {index === 0 && <Badge tone="info" size="sm">Prochain</Badge>}
                  <Button variant="danger-ghost" size="icon-sm" aria-label={`Supprimer le retournement du ${formatDateTime(schedule.date)}`} onClick={() => removeSchedule(schedule.id)}><Trash2 className="h-4 w-4" /></Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <CommandHistory incubatorId={selectedIncubatorId} refreshKey={JSON.stringify(Object.keys(commands))} />
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => { const pending = confirm; setConfirm(null); run(pending.key, pending.actuator, pending.action, pending.label); }}
        variant="primary"
        title={`${confirm?.label ?? ''} ?`}
        message={confirm?.message}
        confirmLabel="Envoyer la commande"
      />
    </div>
  );
}
