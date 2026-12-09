import React, { useEffect, useMemo, useState } from 'react';

import { Download, LineChart, Table2 } from 'lucide-react';

import MeasureChart from '../../components/charts/MeasureChart';
import RecentAlertsCard from '../../components/RecentAlertsCard';
import {
  Alert, Button, Card, DataList, EmptyState, Field, PageHeader, Popover, Segmented, Spinner,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import {
  formatDateTime, formatNumber, isNum,
} from '../../lib/format';
import { findGaps, inTolerance, seriesStats } from '../../lib/stats';
import { apiClient } from '../../services/cloud/apiClient';

const PERIODS = [
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 jours' },
  { value: '30d', label: '30 jours' },
  { value: 'custom', label: 'Dates' },
];
const PAGE = 50;

function download(content, filename, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function toCsv(rows) {
  const header = ['horodatage', 'temperature_c', 'humidite_pct', 'chauffage_pct', 'consigne_temperature_c', 'consigne_humidite_pct', 'heure_estimee'];
  const lines = rows.map((row) => [
    row.timestamp, row.temperature ?? '', row.humidite ?? '', row.heating_pwm ?? '',
    row.target_temperature ?? '', row.target_humidity ?? '', row.time_estimated ? 'oui' : 'non',
  ].join(';'));
  return [header.join(';'), ...lines].join('\n');
}

function Stat({ label, stats, unit, digits = 1 }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4 shadow-card">
      <p className="text-body font-medium text-ink-soft">{label}</p>
      {stats ? (
        <>
          <p className="num mt-2 text-[1.5rem] leading-8 text-ink">{formatNumber(stats.avg, digits)}<span className="ml-1 text-body text-ink-soft">{unit} moy.</span></p>
          <p className="num mt-1 text-caption text-ink-soft">min {formatNumber(stats.min, digits)} · max {formatNumber(stats.max, digits)} {unit}</p>
        </>
      ) : <p className="mt-2 text-body text-ink-faint">Aucune donnée</p>}
    </div>
  );
}

export default function Historique() {
  const { selectedIncubator, selectedIncubatorId } = useIncubator();
  const [period, setPeriod] = useState('24h');
  const [range, setRange] = useState({ from: '', to: '' });
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(PAGE);
  const [alarms, setAlarms] = useState(null);

  useEffect(() => {
    if (!selectedIncubatorId) return undefined;
    let alive = true;
    setAlarms(null);
    apiClient.getIncubatorAlarms(selectedIncubatorId)
      .then((data) => { if (alive) setAlarms(data); })
      .catch(() => { if (alive) setAlarms([]); });
    return () => { alive = false; };
  }, [selectedIncubatorId]);

  const query = period === 'custom' ? (range.from && range.to && range.from <= range.to ? `${range.from}_${range.to}` : null) : period;

  useEffect(() => {
    if (!selectedIncubatorId || !query) return undefined;
    let alive = true;
    setRows(null);
    setVisible(PAGE);
    apiClient.getIncubatorMesures(selectedIncubatorId, query)
      .then((data) => { if (alive) { setRows(data); setError(''); } })
      .catch((err) => { if (alive) { setRows([]); setError(err.message || 'Historique indisponible.'); } });
    return () => { alive = false; };
  }, [selectedIncubatorId, query]);

  const points = useMemo(() => (rows || []).map((row) => ({
    t: new Date(row.timestamp).getTime(),
    temperature: row.temperature,
    humidity: row.humidite,
    heating: row.heating_pwm,
    target_temperature: row.target_temperature,
    target_humidity: row.target_humidity,
  })), [rows]);
  const latestTargets = useMemo(() => {
    const last = [...points].reverse().find((point) => isNum(point.target_temperature) || isNum(point.target_humidity));
    return { temperature: last?.target_temperature, humidity: last?.target_humidity };
  }, [points]);
  const tempStats = seriesStats(points, 'temperature');
  const humStats = seriesStats(points, 'humidity');
  const tolerance = inTolerance(points, 'temperature', 'target_temperature', 0.5);
  const gaps = findGaps(points, 20 * 60 * 1000);
  const sortedRows = useMemo(() => [...(rows || [])].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)), [rows]);
  const fileBase = `historique_${(selectedIncubator?.nom || 'couveuse').replace(/\W+/g, '_')}_${query || period}`;

  const columns = [
    { key: 'time', header: 'Horodatage', render: (row) => <span className="num">{formatDateTime(row.timestamp)}{row.time_estimated ? ' *' : ''}</span> },
    { key: 'temp', header: 'Température', className: 'text-right', render: (row) => <span className="num">{isNum(row.temperature) ? `${formatNumber(row.temperature)} °C` : '—'}</span> },
    { key: 'hum', header: 'Humidité', className: 'text-right', render: (row) => <span className="num">{isNum(row.humidite) ? `${formatNumber(row.humidite, 0)} %` : '—'}</span> },
    { key: 'pwm', header: 'Chauffage', className: 'text-right', render: (row) => <span className="num">{isNum(row.heating_pwm) ? `${row.heating_pwm} %` : '—'}</span> },
    { key: 'target', header: 'Consignes', className: 'text-right', render: (row) => <span className="num text-ink-soft">{isNum(row.target_temperature) ? `${formatNumber(row.target_temperature)} °C` : '—'} · {isNum(row.target_humidity) ? `${row.target_humidity} %` : '—'}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Historique des mesures"
        description={selectedIncubator ? `Mesures enregistrées par le module de « ${selectedIncubator.nom} », y compris celles transmises après une coupure.` : 'Choisissez une couveuse.'}
        actions={(
          <Popover width="w-56" label="Exporter" trigger={({ toggle, props }) => (
            <Button icon={Download} onClick={toggle} disabled={!rows?.length} {...props}>Exporter</Button>
          )}>
            {({ close }) => (
              <div className="p-1.5">
                <button type="button" className="w-full rounded-control px-2.5 py-2 text-left text-body hover:bg-surface-muted" onClick={() => { close(); download(toCsv(sortedRows), `${fileBase}.csv`, 'text/csv'); }}>CSV (tableur)</button>
                <button type="button" className="w-full rounded-control px-2.5 py-2 text-left text-body hover:bg-surface-muted" onClick={() => { close(); download(JSON.stringify(sortedRows, null, 2), `${fileBase}.json`, 'application/json'); }}>JSON</button>
              </div>
            )}
          </Popover>
        )}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Segmented label="Période" options={PERIODS} value={period} onChange={setPeriod} />
        {period === 'custom' && (
          <div className="flex gap-2">
            <Field label="Du" className="w-40"><input type="date" className="input-field" value={range.from} max={range.to || undefined} onChange={(event) => setRange({ ...range, from: event.target.value })} /></Field>
            <Field label="Au" className="w-40"><input type="date" className="input-field" value={range.to} min={range.from || undefined} onChange={(event) => setRange({ ...range, to: event.target.value })} /></Field>
          </div>
        )}
      </div>

      {error && <Alert tone="crit" title="Historique indisponible">{error}</Alert>}
      {period === 'custom' && !query ? (
        <Card><EmptyState icon={LineChart} title="Choisissez deux dates" description="La date de début doit précéder la date de fin." compact /></Card>
      ) : rows === null ? <Spinner /> : (
        <>
          <section aria-label="Statistiques de la période" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Stat label="Température" stats={tempStats} unit="°C" />
            <Stat label="Humidité" stats={humStats} unit="%" digits={0} />
            <div className="rounded-card border border-line bg-surface p-4 shadow-card">
              <p className="text-body font-medium text-ink-soft">Tenue de consigne</p>
              <p className="num mt-2 text-[1.5rem] leading-8 text-ink">{tolerance ? `${Math.round(tolerance.ratio * 100)} %` : '—'}</p>
              <p className="mt-1 text-caption text-ink-soft">des mesures à ±0,5 °C de la consigne</p>
            </div>
            <div className="rounded-card border border-line bg-surface p-4 shadow-card">
              <p className="text-body font-medium text-ink-soft">Mesures</p>
              <p className="num mt-2 text-[1.5rem] leading-8 text-ink">{rows.length}</p>
              <p className="mt-1 text-caption text-ink-soft">{gaps.length ? `${gaps.length} interruption${gaps.length > 1 ? 's' : ''} de plus de 20 min` : 'Aucune interruption notable'}</p>
            </div>
          </section>

          <Card title="Température et humidité" icon={LineChart}>
            <MeasureChart points={points} targets={latestTargets} height={300} />
          </Card>
          <Card title="Activité du chauffage" description="Puissance demandée à la résistance (0–100 %)">
            <MeasureChart points={points} series={['heating']} height={160} emptyText="Aucune donnée de chauffage sur cette période." />
          </Card>

          <RecentAlertsCard
            allTo="/alertes"
            alerts={alarms && [...alarms]
              .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
              .map((alarm) => ({ id: alarm.id, message: alarm.message, at: alarm.timestamp, active: alarm.active }))}
          />

          <Card title="Données brutes" icon={Table2} padding="none" description={rows.some((row) => row.time_estimated) ? '* heure estimée : mesure prise avant la synchronisation de l’horloge du module' : undefined}>
            <DataList
              caption="Mesures de la période"
              columns={columns}
              rows={sortedRows.slice(0, visible)}
              rowKey={(row) => `${row.timestamp}-${row.temperature}-${row.humidite}`}
              empty={<EmptyState compact icon={Table2} title="Aucune mesure sur cette période" />}
            />
            {sortedRows.length > visible && (
              <div className="border-t border-line p-3 text-center">
                <Button variant="ghost" onClick={() => setVisible((value) => value + PAGE)}>Afficher {Math.min(PAGE, sortedRows.length - visible)} mesures de plus</Button>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
