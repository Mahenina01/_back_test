import React, { useCallback, useEffect, useMemo, useState } from 'react';

import {
  AlertTriangle, CalendarDays, Clock, Droplets, Flame, LineChart, RotateCw, Thermometer,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import IncubationManager from '../../components/IncubationManager';
import { RoleBadge } from '../../components/online/IncubatorCard';
import EquipmentStates from '../../components/supervision/EquipmentStates';
import IncubatorScene from '../../components/supervision/IncubatorScene';
import { humidityStatus, temperatureStatus } from '../../components/supervision/readingStatus';
import MeasureChart from '../../components/charts/MeasureChart';
import {
  Alert, Badge, Button, Card, CommandStatus, ConfirmDialog, ConnectionBadge, EmptyState, linkInfo, Metric, PageHeader, Spinner,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { useLiveData } from '../../context/LiveDataContext';
import { useCommands } from '../../hooks/useCommands';
import {
  couveuseNumber, formatDate, formatDuration, formatNumber, formatRelative, isNum,
} from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';

function useCountdown(targetMs) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!targetMs) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [targetMs]);
  return targetMs ? Math.max(0, Math.round((targetMs - now) / 1000)) : null;
}

export default function Supervision() {
  const { selectedIncubator, selectedIncubatorId, refreshIncubators, loading: incubatorsLoading } = useIncubator();
  const { derniereMesure } = useLiveData();
  const { commands, send, isBusy } = useCommands(selectedIncubatorId);
  const [details, setDetails] = useState(null);
  const [history, setHistory] = useState(null);
  const [alarms, setAlarms] = useState([]);
  const [confirmTurn, setConfirmTurn] = useState(false);
  const [error, setError] = useState('');

  const loadDetails = useCallback(async () => {
    if (!selectedIncubatorId) return;
    try {
      const [incubator, readings, incubatorAlarms] = await Promise.all([
        apiClient.getIncubator(selectedIncubatorId),
        apiClient.getIncubatorMesures(selectedIncubatorId, '24h').catch(() => []),
        apiClient.getIncubatorAlarms(selectedIncubatorId).catch(() => []),
      ]);
      setDetails(incubator);
      setHistory(readings);
      setAlarms(incubatorAlarms);
      setError('');
    } catch (err) {
      setError(err.message || 'Impossible de charger la couveuse.');
    }
  }, [selectedIncubatorId]);

  useEffect(() => {
    setDetails(null);
    setHistory(null);
    loadDetails();
    const timer = setInterval(loadDetails, 60000);
    return () => clearInterval(timer);
  }, [loadDetails]);

  // Mesure temps réel (poll 5 s) sinon dernière mesure connue du serveur.
  const live = derniereMesure?.data;
  const reading = useMemo(() => live || details?.data || null, [live, details]);
  const link = selectedIncubator?.link ?? details?.link;
  const stale = link !== 'online';
  const readingAt = reading?.timestamp;
  const nextTurnAt = !stale && isNum(reading?.next_turn_s) && readingAt
    ? new Date(readingAt).getTime() + reading.next_turn_s * 1000 : null;
  const nextTurnIn = useCountdown(nextTurnAt);

  const points = useMemo(() => (history || []).map((item) => ({
    t: new Date(item.timestamp).getTime(),
    temperature: item.temperature,
    humidity: item.humidite,
  })), [history]);

  if (incubatorsLoading && !selectedIncubator) return <Spinner />;
  if (!selectedIncubator) {
    return (
      <Card>
        <EmptyState icon={Thermometer} title="Aucune couveuse sélectionnée" description="Créez une couveuse puis associez-lui un module pour la superviser." action={<Button as={Link} to="/couveuses" variant="primary">Mes couveuses</Button>} />
      </Card>
    );
  }

  const incubationActive = Boolean(details?.date_debut_incubation && details?.date_fin_incubation);
  const turnCommand = commands.turn;
  const activeAlarms = alarms.filter((alarm) => alarm.active);

  const turnNow = async () => {
    setConfirmTurn(false);
    try { await send('turn', 'turning_motor', 'trigger', { label: 'Retournement manuel' }); } catch { /* affiché par le suivi */ }
  };

  const startIncubation = async (profile) => {
    const saved = profile.id ? profile : await apiClient.postProfile(profile);
    await apiClient.startCycle(selectedIncubatorId, saved.id);
    await Promise.all([loadDetails(), refreshIncubators()]);
  };
  const resetIncubation = async () => {
    await apiClient.cancelCycle(selectedIncubatorId);
    await Promise.all([loadDetails(), refreshIncubators()]);
  };
  const renewIncubation = async () => {
    let profile = details?.current_profile;
    if (!profile?.id) profile = (await apiClient.getCycle(selectedIncubatorId))?.species_profile;
    if (!profile?.id) throw new Error('Le profil de l’incubation en cours est introuvable.');
    await startIncubation(profile);
  };

  const totalDays = details?.duree_jours;
  const day = details?.jour_incubation;
  const progress = incubationActive && totalDays ? Math.min(100, (day / totalDays) * 100) : 0;
  const finished = incubationActive && new Date(details.date_fin_incubation).getTime() <= Date.now();

  return (
    <div className="space-y-6">
      <PageHeader
        title={selectedIncubator.nom}
        description={readingAt ? `Dernière communication ${formatRelative(readingAt)}` : 'Aucune donnée reçue de ce module'}
        meta={(
          <span className="mt-2 flex flex-wrap items-center gap-2 text-body text-ink-soft">
            <ConnectionBadge link={link} />
            <RoleBadge role={selectedIncubator.device_role} size="md" />
            {selectedIncubator.hardware_id && <span className="num">{couveuseNumber(selectedIncubator.hardware_id)}</span>}
          </span>
        )}
        actions={(
          <>
            <Button as={Link} to="/historique" icon={LineChart}>Historique</Button>
            <Button variant="primary" icon={RotateCw} onClick={() => setConfirmTurn(true)} loading={isBusy('turn')} disabled={link !== 'online'}>
              Retourner maintenant
            </Button>
          </>
        )}
      />

      {error && <Alert tone="crit" title="Données indisponibles" action={<Button size="sm" onClick={loadDetails}>Réessayer</Button>}>{error}</Alert>}
      {stale && link && (
        <Alert tone={linkInfo(link).tone === 'crit' ? 'crit' : 'warn'} title={linkInfo(link).label}
          action={link === 'no_device' ? <Button as={Link} to="/equipements" size="sm">Associer un module</Button> : null}>
          {linkInfo(link).description} {readingAt && link !== 'no_device' && `Valeurs affichées : dernière mesure reçue ${formatRelative(readingAt)}.`}
          {link !== 'no_device' && ' Les commandes restent en attente jusqu’au retour de la liaison.'}
        </Alert>
      )}
      {turnCommand && <Card padding="sm"><CommandStatus command={turnCommand} /></Card>}
      {activeAlarms.length > 0 && (
        <Alert tone="crit" title={`${activeAlarms.length} alerte${activeAlarms.length > 1 ? 's' : ''} active${activeAlarms.length > 1 ? 's' : ''}`} action={<Button as={Link} to="/alertes" size="sm">Voir</Button>}>
          {activeAlarms.map((alarm) => alarm.message).join(' · ')}
        </Alert>
      )}

      <section aria-label="Mesures en temps réel" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Metric label="Température" icon={Thermometer} size="lg" muted={stale}
          value={isNum(reading?.temperature) ? formatNumber(reading.temperature) : null} unit="°C"
          hint={isNum(reading?.target_temperature) ? `Consigne ${formatNumber(reading.target_temperature)} °C` : 'Consigne inconnue'}
          status={stale ? null : temperatureStatus(reading)} />
        <Metric label="Humidité" icon={Droplets} size="lg" muted={stale}
          value={isNum(reading?.humidity) && !reading?.sensor_fault ? formatNumber(reading.humidity, 0) : null} unit="%"
          hint={isNum(reading?.target_humidity) ? `Consigne ${formatNumber(reading.target_humidity, 0)} %` : 'Consigne inconnue'}
          status={stale ? null : humidityStatus(reading)} />
        <Metric label="Chauffage" icon={Flame} muted={stale}
          value={isNum(reading?.heating_pwm) ? reading.heating_pwm : null} unit="%"
          hint={reading?.heater_on === true ? 'Résistance active' : reading?.heater_on === false ? 'Résistance au repos' : 'État inconnu'} />
        <Metric label="Prochain retournement" icon={Clock} muted={stale}
          value={nextTurnIn !== null ? formatDuration(nextTurnIn, { compact: true }) : null}
          hint={reading?.motor_running ? 'Retournement en cours' : reading?.turn_auto === false ? 'Retournement automatique désactivé' : isNum(reading?.turn_interval_h) ? `Toutes les ${reading.turn_interval_h} h` : 'Non programmé'} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card title="Chambre d'incubation" description={stale ? 'État au moment de la dernière mesure reçue' : 'État réel transmis par le module'}>
          <div className="mx-auto max-w-xl">
            <IncubatorScene
              compact
              turning={Boolean(reading?.motor_running) && !stale}
              hatching={false}
              inclineSide="right"
              temperature={isNum(reading?.temperature) ? `${formatNumber(reading.temperature)} °C` : '—'}
              humidite={isNum(reading?.humidity) && !reading?.sensor_fault ? `${formatNumber(reading.humidity, 0)} %` : '—'}
              pwmChauffage={isNum(reading?.heating_pwm) ? `${reading.heating_pwm} %` : '—'}
            />
          </div>
        </Card>
        <Card title="État des équipements" description={stale ? 'Dernier état connu' : 'Mis à jour toutes les 5 secondes'}>
          <EquipmentStates reading={reading} stale={stale} />
        </Card>
      </div>

      <Card
        title="Incubation"
        icon={CalendarDays}
        actions={(
          <IncubationManager
            onStart={startIncubation}
            onReset={resetIncubation}
            onRenew={renewIncubation}
            currentProfile={details?.current_profile}
            currentDateDebut={details?.date_debut_incubation}
            currentDateFin={details?.date_fin_incubation}
            isIncubationActive={incubationActive}
          />
        )}
      >
        {!details ? <Spinner inline label="Chargement…" /> : incubationActive ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-body text-ink">
                <span className="font-semibold">{details.espece_active}</span>
                <span className="text-ink-soft"> · du {formatDate(details.date_debut_incubation)} au {formatDate(details.date_fin_incubation)}</span>
              </p>
              <p className="num text-body text-ink">Jour {day} / {totalDays}</p>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-sunken" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Progression de l'incubation">
              <div className="h-full rounded-full bg-brand-strong" style={{ width: `${progress}%` }} />
            </div>
            {finished && <Badge tone="ok" dot>Terme atteint : éclosion attendue</Badge>}
          </div>
        ) : (
          <p className="text-body text-ink-soft">Aucune incubation en cours. Démarrez-en une pour suivre la progression et les consignes par phase.</p>
        )}
      </Card>

      <Card title="Dernières 24 heures" icon={LineChart} actions={<Link to="/historique" className="text-body font-medium text-ink-soft hover:text-ink">Historique complet</Link>}>
        {history === null ? <Spinner inline /> : (
          <MeasureChart points={points} targets={{ temperature: reading?.target_temperature, humidity: reading?.target_humidity }} />
        )}
      </Card>

      {alarms.length > 0 && (
        <Card title="Alertes récentes" icon={AlertTriangle} padding="none" actions={<Link to="/alertes" className="text-body font-medium text-ink-soft hover:text-ink">Toutes</Link>}>
          <ul className="divide-y divide-line">
            {alarms.slice(0, 4).map((alarm) => (
              <li key={alarm.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0">
                  <p className="truncate text-body text-ink">{alarm.message}</p>
                  <p className="text-caption text-ink-soft">{formatRelative(alarm.timestamp)}</p>
                </div>
                <Badge tone={alarm.active ? 'crit' : 'idle'} dot>{alarm.active ? 'Active' : 'Résolue'}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ConfirmDialog
        open={confirmTurn}
        onClose={() => setConfirmTurn(false)}
        onConfirm={turnNow}
        variant="primary"
        title="Retourner les œufs maintenant ?"
        message="Le plateau va basculer une fois. La commande est transmise au MASTER puis au module ; elle n'est considérée exécutée qu'à la fin de course du moteur."
        confirmLabel="Retourner"
      />
    </div>
  );
}
