import React, { useEffect, useMemo, useState } from 'react';

import { Download, LineChart } from 'lucide-react';

import MeasureChart from '../../components/charts/MeasureChart';
import RecentAlertsCard from '../../components/RecentAlertsCard';
import {
  Button, Card, EmptyState, Metric, PageHeader, Segmented, Spinner,
} from '../../components/ui';
import { formatNumber } from '../../lib/format';
import { findGaps, inTolerance, seriesStats } from '../../lib/stats';
import { localDb, RETENTION_DAYS } from '../../services/storage/localDb';
import { useLocal } from '../../services/local/LocalContext';
import ModulePicker from './ModulePicker';
import { useSelectedModule } from './useSelectedModule';

const PERIODS = { '6h': 6 * 3600e3, '24h': 24 * 3600e3, '7j': 7 * 86400e3, '30j': 30 * 86400e3 };

export default function OfflineHistorique() {
  const { module, modules, select } = useSelectedModule();
  const [period, setPeriod] = useState('24h');
  const [rows, setRows] = useState(null);
  const { alerts } = useLocal();
  const recentAlerts = useMemo(() => alerts
    .filter((alert) => alert.uid === module?.uid)
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((alert) => ({ id: alert.id, message: alert.message, at: alert.startedAt, active: !alert.endedAt })), [alerts, module?.uid]);

  useEffect(() => {
    if (!module?.uid) return undefined;
    let alive = true;
    setRows(null);
    localDb.readings(module.uid, Date.now() - PERIODS[period]).then((data) => alive && setRows(data)).catch(() => alive && setRows([]));
    return () => { alive = false; };
  }, [module?.uid, period]);

  const points = useMemo(() => (rows || []).map((row) => ({
    t: row.t, temperature: row.temperature, humidity: row.humidity, heating: row.heating_pwm,
    target_temperature: row.target_temperature,
  })), [rows]);
  const temp = seriesStats(points, 'temperature');
  const hum = seriesStats(points, 'humidity');
  const tolerance = inTolerance(points, 'temperature', 'target_temperature', 0.5);
  const gaps = findGaps(points, 5 * 60000);
  const lastTarget = [...(rows || [])].reverse().find((row) => row.target_temperature !== null);

  const exportCsv = () => {
    const csv = ['horodatage;temperature_c;humidite_pct;consigne_temp_c;consigne_hum_pct;chauffage_pct;source',
      ...(rows || []).map((row) => [new Date(row.t).toISOString(), row.temperature ?? '', row.humidity ?? '', row.target_temperature ?? '', row.target_humidity ?? '', row.heating_pwm ?? '', row.source].join(';'))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: `historique_local_${module.uid}_${period}.csv` }).click();
    URL.revokeObjectURL(url);
  };

  if (!module) return <Card><EmptyState icon={LineChart} title="Aucune couveuse connue sur cet appareil" /></Card>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Historique local"
        description={`Mesures de « ${module.nom} » enregistrées sur cet appareil (conservées ${RETENTION_DAYS} jours). Les périodes où l’application n’était pas connectée ne sont couvertes que par le journal du MASTER.`}
        actions={(
          <>
            <ModulePicker modules={modules} value={module.uid} onChange={select} />
            <Button icon={Download} onClick={exportCsv} disabled={!rows?.length}>Exporter</Button>
          </>
        )}
      />
      <Segmented label="Période" value={period} onChange={setPeriod} options={Object.keys(PERIODS).map((value) => ({ value, label: value.replace('j', ' jours').replace('h', ' h') }))} />

      {rows === null ? <Spinner /> : rows.length === 0 ? (
        <Card><EmptyState icon={LineChart} title="Aucune mesure sur cette période" description="Les mesures s’enregistrent tant que l’application est connectée au MASTER." /></Card>
      ) : (
        <>
          <section aria-label="Statistiques" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Metric label="Température" value={temp ? formatNumber(temp.avg) : null} unit="°C moy." hint={temp ? `min ${formatNumber(temp.min)} · max ${formatNumber(temp.max)} °C` : 'Aucune mesure valide'} />
            <Metric label="Humidité" value={hum ? formatNumber(hum.avg, 0) : null} unit="% moy." hint={hum ? `min ${formatNumber(hum.min, 0)} · max ${formatNumber(hum.max, 0)} %` : 'Aucune mesure valide'} />
            <Metric label="Tenue de consigne" value={tolerance ? Math.round(tolerance.ratio * 100) : null} unit="%" hint="des mesures à ±0,5 °C de la consigne" />
            <Metric label="Mesures" value={rows.length} hint={gaps.length ? `${gaps.length} interruption${gaps.length > 1 ? 's' : ''} de plus de 5 min` : 'Aucune interruption notable'} />
          </section>
          <Card title="Température et humidité">
            <MeasureChart points={points} targets={{ temperature: lastTarget?.target_temperature, humidity: lastTarget?.target_humidity }} />
          </Card>
          <Card title="Activité du chauffage" description="Puissance demandée à la résistance (0–100 %)">
            <MeasureChart points={points} series={['heating']} height={180} />
          </Card>
        </>
      )}

      <RecentAlertsCard alerts={recentAlerts} allTo="/offline/alertes" />
    </div>
  );
}
