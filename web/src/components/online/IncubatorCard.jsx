import React from 'react';

import { AlertTriangle, ChevronRight, Clock, Droplets, Thermometer } from 'lucide-react';

import {
  cx, displayNumber, formatNumber, formatRelative, isNum,
} from '../../lib/format';
import Badge from '../ui/Badge';
import ConnectionBadge from '../ui/ConnectionBadge';

function Reading({ icon: Icon, label, value, unit, target, stale }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-caption text-ink-soft">
        <Icon className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" /> {label}
      </p>
      <p className={cx('num mt-1 text-[1.625rem] font-medium leading-8 tracking-tight', stale || !isNum(value) ? 'text-ink-faint' : 'text-ink')}>
        {isNum(value) ? formatNumber(value, unit === '%' ? 0 : 1) : '—'}
        {isNum(value) && <span className="ml-0.5 text-body font-normal text-ink-soft">{unit}</span>}
      </p>
      <p className="text-caption text-ink-soft">{isNum(target) ? `Consigne ${formatNumber(target, unit === '%' ? 0 : 1)} ${unit}` : ' '}</p>
    </div>
  );
}

export function RoleBadge({ role, size = 'sm' }) {
  if (!role) return null;
  if (role === 'unconfigured') return <Badge tone="warn" size={size}>À configurer</Badge>;
  return <Badge tone={role === 'master' ? 'brand' : 'outline'} size={size}>{role === 'master' ? 'MASTER' : 'SLAVE'}</Badge>;
}

// Carte de synthèse d'une couveuse : uniquement des données réellement reçues.
export default function IncubatorCard({ incubator, onOpen }) {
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
            <h3 className="truncate text-title text-ink">{incubator.nom}</h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-caption text-ink-soft">
              <RoleBadge role={incubator.device_role} />
              <span className="num">{incubator.device_role ? `N° ${displayNumber(incubator.hardware_id, incubator.id)}` : 'Aucune couveuse reliée'}</span>
            </p>
          </div>
          <ConnectionBadge link={incubator.link} size="sm" />
        </div>

        <div className="mt-4 grid w-full grid-cols-2 gap-4">
          <Reading icon={Thermometer} label="Température" value={latest?.temperature} unit="°C" target={latest?.target_temperature} stale={stale} />
          <Reading icon={Droplets} label="Humidité" value={latest?.humidity} unit="%" target={latest?.target_humidity} stale={stale} />
        </div>

        {latest?.sensor_fault && (
          <p className="mt-3 flex items-center gap-1.5 text-caption font-medium text-crit"><AlertTriangle className="h-3.5 w-3.5" /> Sonde en défaut</p>
        )}

        <div className="mt-4 w-full">
          {cycle ? (
            <>
              <div className="flex items-center justify-between text-caption">
                <span className="truncate text-ink">{cycle.species || 'Incubation'} · jour <span className="num">{cycle.current_day}</span></span>
                {progress !== null && <span className="num text-ink-soft">{Math.round(progress)} %</span>}
              </div>
              {progress !== null && (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Progression de l'incubation">
                  <div className="h-full rounded-full bg-brand-strong" style={{ width: `${progress}%` }} />
                </div>
              )}
            </>
          ) : <p className="text-caption text-ink-soft">Aucune incubation en cours</p>}
        </div>
      </button>
      <footer className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-caption text-ink-soft sm:px-5">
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
