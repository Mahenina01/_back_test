import React from 'react';

import {
  AlertTriangle, ChevronRight, Clock, CornerDownRight, Droplets, Thermometer, TrendingDown, TrendingUp,
} from 'lucide-react';

import {
  couveuseNumber, cx, displayNumber, formatNumber, formatRelative, isNum,
} from '../../lib/format';
import { formatGap, GAP_THRESHOLDS, setpointGap } from '../../lib/setpoint';
import Sparkline, { Ring } from '../charts/Sparkline';
import Badge from '../ui/Badge';
import ConnectionBadge from '../ui/ConnectionBadge';

// Sens de variation sur la dernière heure (4 tranches de 15 min), et s'il
// rapproche la mesure de la consigne (vert) ou l'en éloigne (orange).
function trendOf(series, value, target, threshold) {
  const clean = series.filter(isNum);
  if (!isNum(value) || clean.length < 5) return null;
  const before = clean[clean.length - 5];
  const delta = value - before;
  if (Math.abs(delta) < threshold) return null;
  const towardTarget = isNum(target) ? Math.abs(value - target) < Math.abs(before - target) : true;
  return { up: delta > 0, good: towardTarget };
}

const GAP_TONES = { ok: 'bg-ok-soft text-ok', warn: 'bg-warn-soft text-warn', crit: 'bg-crit-soft text-crit' };

function MetricPanel({
  icon: Icon, label, value, unit, target, stale, series, color, digits, threshold, gapLimits,
}) {
  const shown = isNum(value) && !stale;
  const gap = shown ? setpointGap(value, target, gapLimits) : null;
  const trend = shown ? trendOf(series, value, target, threshold) : null;
  const TrendIcon = trend?.up ? TrendingUp : TrendingDown;
  const ratio = shown && isNum(target) && target > 0 ? value / target : null;
  return (
    <div className="flex min-w-0 flex-col rounded-card border border-line p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-1.5 text-body text-ink-soft">
            <Icon className="h-4 w-4 flex-shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span className="truncate">{label}</span>
          </p>
          <p className={cx('num mt-1.5 flex items-baseline gap-1 whitespace-nowrap font-mono text-[1.5rem] font-medium leading-8 tracking-[-0.04em] sm:text-[1.75rem]', shown ? (gap?.tone === 'crit' ? 'text-crit' : 'text-ink') : 'text-ink-faint')}>
            {isNum(value) ? formatNumber(value, digits) : '—'}
            {isNum(value) && <span className="text-lead font-normal text-ink-soft">{unit}</span>}
            {trend && (
              <TrendIcon
                className={cx('ml-1 h-4 w-4 self-center', trend.good ? 'text-ok' : 'text-crit')}
                strokeWidth={2}
                aria-label={trend.up ? 'en hausse' : 'en baisse'}
              />
            )}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-ink-soft">
            <span className="truncate">{isNum(target) ? <>Consigne <span className="num font-medium text-ink">{formatNumber(target, digits)} {unit}</span></> : 'Aucune consigne reçue'}</span>
            {gap && gap.tone !== 'ok' && (
              <span className={cx('num rounded-full px-1.5 font-mono text-[11px] font-semibold leading-5', GAP_TONES[gap.tone])} title="Écart à la consigne">
                {formatGap(gap.delta, digits, unit)}
              </span>
            )}
          </p>
        </div>
        {ratio !== null && (
          <span className="relative hidden flex-shrink-0 sm:block">
            <Ring ratio={ratio} color={color} size={52} stroke={5} label={`${Math.round(ratio * 100)} % de la consigne`} />
            <span className="num absolute inset-0 flex items-center justify-center font-mono text-[11px] font-medium text-ink" aria-hidden="true">{Math.round(ratio * 100)}%</span>
          </span>
        )}
      </div>
      {series.filter(isNum).length > 1 && <Sparkline values={series} target={target} color={color} height={40} className="mt-3 w-full" />}
    </div>
  );
}

export function RoleBadge({ role, size = 'sm' }) {
  if (!role) return null;
  if (role === 'unconfigured') return <Badge tone="warn" size={size}>À configurer</Badge>;
  return <Badge tone={role === 'master' ? 'brand' : 'outline'} size={size}>{role === 'master' ? 'MASTER' : 'SLAVE'}</Badge>;
}

// Carte de synthèse d'une couveuse : uniquement des données réellement reçues.
// `trend` : points moyennés des dernières heures ({ temperature, humidity }).
// `masterName` : nom du MASTER qui pilote cette SLAVE (s'il est dans le compte).
export default function IncubatorCard({
  incubator, onOpen, trend = [], masterName,
}) {
  const { latest, cycle } = incubator;
  const stale = !['online', 'local_ok'].includes(incubator.link);
  const alarms = incubator.active_alarms || 0;
  const progress = cycle?.current_day && cycle.end_date && cycle.start_date
    ? Math.min(100, Math.max(0, ((Date.now() - new Date(cycle.start_date)) / (new Date(cycle.end_date) - new Date(cycle.start_date))) * 100))
    : null;
  return (
    <article className={cx('group flex flex-col rounded-card border bg-surface shadow-card transition-colors', alarms ? 'border-crit/40' : 'border-line hover:border-line-strong')}>
      <button type="button" onClick={onOpen} className="flex flex-1 flex-col p-4 text-left sm:p-5" aria-label={`Superviser ${incubator.nom}`}>
        <div className="flex w-full items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-title font-semibold uppercase tracking-wide text-ink">{incubator.nom}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-caption text-ink-soft">
              <RoleBadge role={incubator.device_role} />
              <span className="num">{incubator.device_role ? `N° ${incubator.number ?? displayNumber(incubator.hardware_id, incubator.id)}` : 'Aucune couveuse reliée'}</span>
            </p>
            {incubator.device_role === 'slave' && (
              <p className="mt-1 flex min-w-0 items-start gap-1 text-caption text-ink-soft">
                <CornerDownRight className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-brand" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  Pilotée par le MASTER{' '}
                  <span className="font-semibold uppercase text-ink">
                    {masterName || (couveuseNumber(incubator.gateway_hardware_id) ? `N° ${couveuseNumber(incubator.gateway_hardware_id)}` : 'inconnu')}
                  </span>
                </span>
              </p>
            )}
          </div>
          <ConnectionBadge link={incubator.link} size="sm" />
        </div>

        <div className="mt-4 grid w-full grid-cols-2 gap-2.5 sm:gap-4">
          <MetricPanel
            icon={Thermometer}
            label="Température"
            value={latest?.temperature}
            unit="°C"
            target={latest?.target_temperature}
            stale={stale}
            series={trend.map((point) => point.temperature)}
            color="chart-temp"
            digits={1}
            threshold={0.1}
            gapLimits={GAP_THRESHOLDS.temperature}
          />
          <MetricPanel
            icon={Droplets}
            label="Humidité"
            value={latest?.humidity}
            unit="%"
            target={latest?.target_humidity}
            stale={stale}
            series={trend.map((point) => point.humidity)}
            color="chart-hum"
            digits={0}
            threshold={1}
            gapLimits={GAP_THRESHOLDS.humidity}
          />
        </div>

        {latest?.sensor_fault && (
          <p className="mt-3 flex items-center gap-1.5 text-caption font-medium text-crit"><AlertTriangle className="h-3.5 w-3.5" /> Sonde en défaut</p>
        )}

        <div className="mt-4 flex w-full items-center justify-between gap-3 text-body">
          {cycle ? (
            <>
              <span className="truncate text-ink">{cycle.species || 'Incubation'} • Jour <span className="num">{cycle.current_day}</span></span>
              {progress !== null && (
                <span className="flex flex-shrink-0 items-center gap-2 text-caption text-ink-soft">
                  <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-sunken" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Progression de l'incubation">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
                  </span>
                  <span className="num">{Math.round(progress)} %</span>
                </span>
              )}
            </>
          ) : <span className="text-ink-soft">Aucune incubation en cours</span>}
        </div>
      </button>
      <footer className="mx-4 flex items-center justify-between gap-2 border-t border-line py-3 text-caption text-ink-soft sm:mx-5">
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
          <Clock className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          {latest?.recorded_at ? `Dernière mesure ${formatRelative(latest.recorded_at)}` : 'Aucune mesure reçue'}
        </span>
        {alarms > 0
          ? <Badge tone="crit" size="sm" icon={AlertTriangle}>{alarms} alerte{alarms > 1 ? 's' : ''}</Badge>
          : <ChevronRight className="h-4 w-4 flex-shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />}
      </footer>
    </article>
  );
}
