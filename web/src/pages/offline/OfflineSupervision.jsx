import React, { useEffect, useState } from 'react';

import {
  Clock, Droplets, Fan, Flame, Layers, RotateCw, Thermometer, Waves,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import MeasureChart from '../../components/charts/MeasureChart';
import { RoleBadge } from '../../components/online/IncubatorCard';
import EquipmentStates from '../../components/supervision/EquipmentStates';
import IncubatorScene, { traySideOf } from '../../components/supervision/IncubatorScene';
import { humidityStatus, temperatureStatus } from '../../components/supervision/readingStatus';
import Setpoint from '../../components/supervision/Setpoint';
import {
  Alert, Badge, Button, Card, CommandStatus, ConfirmDialog, ConnectionBadge, EmptyState, linkInfo, Metric, PageHeader, Segmented, Toggle,
} from '../../components/ui';
import {
  formatDuration, formatNumber, formatRelative, isNum, shortId,
} from '../../lib/format';
import { useFanMode } from '../../hooks/useFanMode';
import { useLocal, useLocalCommands } from '../../services/local/LocalContext';
import { localDb } from '../../services/storage/localDb';
import ModulePicker from './ModulePicker';
import { useSelectedModule } from './useSelectedModule';

function ControlRow({ icon: Icon, label, hint, children, command }) {
  return (
    <div className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-body font-medium text-ink"><Icon className="h-4 w-4 text-ink-soft" /> {label}</p>
          {hint && <p className="text-caption text-ink-soft">{hint}</p>}
        </div>
        <div className="flex items-center gap-2">{children}</div>
      </div>
      <CommandStatus command={command} className="mt-2" />
    </div>
  );
}

export default function OfflineSupervision() {
  const { module, modules, select } = useSelectedModule();
  const { activeAlerts } = useLocal();
  const { commands, send, isBusy } = useLocalCommands(module?.uid);
  const [confirmTurn, setConfirmTurn] = useState(false);
  const [points, setPoints] = useState(null);
  const [interval, setIntervalValue] = useState('');
  // Avant le retour anticipé : un hook doit toujours être appelé.
  const fan = useFanMode(module?.latest, commands.fan, { storageKey: module?.uid ? `fan_mode_local_${module.uid}` : null });

  useEffect(() => {
    if (!module?.uid) return undefined;
    let alive = true;
    const load = () => localDb.readings(module.uid, Date.now() - 6 * 3600e3)
      .then((rows) => alive && setPoints(rows.map((row) => ({ t: row.t, temperature: row.temperature, humidity: row.humidity, heating: row.heating_pwm }))))
      .catch(() => alive && setPoints([]));
    load();
    const timer = setInterval(load, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [module?.uid]);

  if (!module) {
    return <Card><EmptyState title="Aucune couveuse" description="Connectez-vous au MASTER pour voir vos couveuses." action={<Button as={Link} to="/offline/connexion" variant="primary">Connexion au MASTER</Button>} /></Card>;
  }

  const reading = module.latest;
  const stale = module.link !== 'local_ok';
  const disabled = stale;
  const alerts = activeAlerts.filter((alert) => alert.uid === module.uid);
  const run = (key, actuator, action, label) => send(key, actuator, action, { label }).catch(() => {});

  return (
    <div className="space-y-6">
      <PageHeader
        title={module.nom}
        meta={(
          <span className="flex flex-wrap items-center gap-2 text-caption text-ink-soft">
            <ConnectionBadge link={module.link} size="sm" /><RoleBadge role={module.device_role} />
            <span className="num">N° {module.number ?? shortId(module.uid)}</span>
            {reading?.recorded_at && <span>· mesure {formatRelative(reading.recorded_at)}</span>}
          </span>
        )}
        actions={(
          <>
            <ModulePicker modules={modules} value={module.uid} onChange={select} />
            <Button variant="primary" icon={RotateCw} onClick={() => setConfirmTurn(true)} loading={isBusy('turn')} disabled={disabled}>Retourner</Button>
          </>
        )}
      />

      {stale && (
        <Alert tone={linkInfo(module.link).tone === 'crit' ? 'crit' : 'warn'} title={linkInfo(module.link).label}>
          {module.link === 'module_offline'
            ? 'Le MASTER ne reçoit plus cette couveuse. Elle continue de réguler seule avec ses derniers réglages.'
            : 'Le MASTER ne répond pas sur le réseau local.'}
          {reading?.recorded_at && ` Valeurs affichées : dernière mesure reçue ${formatRelative(reading.recorded_at)}.`} Les commandes sont indisponibles.
        </Alert>
      )}
      {alerts.length > 0 && (
        <Alert tone="crit" title={`${alerts.length} alerte${alerts.length > 1 ? 's' : ''} en cours`} action={<Button as={Link} to="/offline/alertes" size="sm">Voir</Button>}>
          {alerts.map((alert) => alert.message).join(' · ')}
        </Alert>
      )}

      <section aria-label="Mesures" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Metric label="Température" icon={Thermometer} size="lg" muted={stale}
          value={isNum(reading?.temperature) ? formatNumber(reading.temperature) : null} unit="°C"
          hint={isNum(reading?.target_temperature) ? `Consigne ${formatNumber(reading.target_temperature)} °C` : 'Consigne inconnue'}
          status={stale ? null : temperatureStatus(reading)} />
        <Metric label="Humidité" icon={Droplets} size="lg" muted={stale}
          value={isNum(reading?.humidity) && !reading?.sensor_fault ? formatNumber(reading.humidity, 0) : null} unit="%"
          hint={isNum(reading?.target_humidity) ? `Consigne ${formatNumber(reading.target_humidity, 0)} %` : 'Consigne inconnue'}
          status={stale ? null : humidityStatus(reading)} />
        <Metric label="Chauffage" icon={Flame} muted={stale} value={isNum(reading?.heating_pwm) ? reading.heating_pwm : null} unit="%"
          hint={reading?.heater_on === true ? 'Résistance active' : reading?.heater_on === false ? 'Résistance au repos' : 'État inconnu'} />
        <Metric label="Prochain retournement" icon={Clock} muted={stale}
          value={isNum(reading?.next_turn_s) && reading?.turn_auto ? formatDuration(reading.next_turn_s, { compact: true }) : null}
          hint={reading?.motor_running ? 'Retournement en cours' : reading?.turn_auto === false ? 'Automatique désactivé' : isNum(reading?.turn_interval_h) ? `Toutes les ${reading.turn_interval_h} h` : 'Inconnu'} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card title="Chambre d'incubation" description={stale ? 'Dernier état connu' : 'État réel transmis par la couveuse'}>
          <div className="mx-auto max-w-xl">
            <IncubatorScene compact turning={Boolean(reading?.motor_running) && !stale} requested={isBusy('turn')} traySide={traySideOf(reading)} hatching={false}
              temperature={isNum(reading?.temperature) ? `${formatNumber(reading.temperature)} °C` : '—'}
              humidite={isNum(reading?.humidity) && !reading?.sensor_fault ? `${formatNumber(reading.humidity, 0)} %` : '—'}
              pwmChauffage={isNum(reading?.heating_pwm) ? `${reading.heating_pwm} %` : '—'} />
          </div>
        </Card>
        <Card title="État des équipements" description={stale ? 'Dernier état connu' : 'Mis à jour toutes les 2 secondes'}>
          <EquipmentStates reading={reading} stale={stale} />
        </Card>
      </div>

      <Card title="Consignes" description="Refusées par la couveuse si les phases automatiques sont actives.">
        <div className="grid gap-4 md:grid-cols-2">
          <Setpoint label="Température cible" icon={Thermometer} unit="°C" current={reading?.target_temperature} min={30} max={40} step={0.1} digits={1}
            onApply={(value) => run('temp', 'temp_setpoint', value, 'Consigne de température')} command={commands.temp} busy={isBusy('temp')} disabled={disabled} />
          <Setpoint label="Humidité cible" icon={Droplets} unit="%" current={reading?.target_humidity} min={30} max={90} step={1} digits={0}
            onApply={(value) => run('hum', 'hum_setpoint', value, 'Consigne d’humidité')} command={commands.hum} busy={isBusy('hum')} disabled={disabled} />
        </div>
      </Card>

      <Card title="Pilotage" description="L’état affiché est celui confirmé par le module.">
        <div className="divide-y divide-line">
          <ControlRow icon={Fan} label="Ventilateur de brassage" hint={`Actuellement : ${reading?.mixing_fan_on === undefined ? 'inconnu' : reading.mixing_fan_on ? 'en marche' : 'arrêté'}`} command={commands.fan}>
            <fieldset disabled={disabled || isBusy('fan')} className="disabled:opacity-60">
              <Segmented size="sm" tone="strong" label="Ventilateur" value={fan.value}
                onChange={(value) => { if (value === fan.value) return; fan.choose(value); run('fan', 'mixing_fan', value, 'Ventilateur'); }}
                options={[{ value: 'auto', label: 'Auto' }, { value: 'on', label: 'Marche' }, { value: 'off', label: 'Arrêt' }]} />
            </fieldset>
          </ControlRow>
          <ControlRow icon={Waves} label="Pompe à eau" hint="Remplissage manuel du réservoir." command={commands.pump}>
            <Badge tone={reading?.pump_on ? 'ok' : 'idle'} dot size="sm">{reading?.pump_on ? 'En marche' : 'Arrêtée'}</Badge>
            <Toggle label="Pompe à eau" checked={Boolean(reading?.pump_on)} pending={isBusy('pump')} disabled={disabled}
              onChange={(next) => run('pump', 'pump', next ? 'on' : 'off', 'Pompe à eau')} />
          </ControlRow>
          <ControlRow icon={RotateCw} label="Retournement automatique" hint={reading?.turn_auto ? `Toutes les ${reading.turn_interval_h} h` : 'Désactivé'} command={commands.turnAuto ?? commands.turnInterval}>
            <form className="flex items-center gap-2" onSubmit={(event) => {
              event.preventDefault();
              const hours = Number(interval);
              if (hours >= 1 && hours <= 24) run('turnInterval', 'turn_interval', Math.round(hours), 'Intervalle de retournement');
            }}>
              <input type="number" min={1} max={24} className="input-field num h-10 w-20" placeholder={reading?.turn_interval_h ?? 'h'} aria-label="Intervalle en heures"
                value={interval} onChange={(event) => setIntervalValue(event.target.value)} disabled={disabled} />
              <Button size="sm" type="submit" disabled={disabled || !interval} loading={isBusy('turnInterval')}>Appliquer</Button>
            </form>
            <Toggle label="Retournement automatique" checked={Boolean(reading?.turn_auto)} pending={isBusy('turnAuto')} disabled={disabled}
              onChange={(next) => run('turnAuto', 'turn_auto', next ? 'on' : 'off', 'Retournement automatique')} />
          </ControlRow>
          <ControlRow icon={Layers} label="Phases automatiques" hint={reading?.phase_auto ? `Actives (phase ${reading.phase})` : 'Désactivées : consignes manuelles'} command={commands.phase}>
            <Toggle label="Phases automatiques" checked={Boolean(reading?.phase_auto)} pending={isBusy('phase')} disabled={disabled}
              onChange={(next) => run('phase', 'phase_auto', next ? 'on' : 'off', 'Phases automatiques')} />
          </ControlRow>
        </div>
      </Card>

      <Card title="Dernières 6 heures" description="Mesures enregistrées sur cet appareil (une par minute) et journal du MASTER.">
        {points === null ? null : <MeasureChart points={points} targets={{ temperature: reading?.target_temperature, humidity: reading?.target_humidity }}
          emptyText="Aucune mesure enregistrée sur cet appareil pour cette période." />}
      </Card>

      <ConfirmDialog open={confirmTurn} onClose={() => setConfirmTurn(false)} variant="primary" confirmLabel="Retourner"
        title="Retourner les œufs maintenant ?" message="Le plateau basculera une fois. L’action est confirmée lorsque le moteur atteint sa butée."
        onConfirm={() => { setConfirmTurn(false); run('turn', 'turning_motor', 'trigger', 'Retournement manuel'); }} />
      {commands.turn && <Card padding="sm"><CommandStatus command={commands.turn} /></Card>}
    </div>
  );
}
