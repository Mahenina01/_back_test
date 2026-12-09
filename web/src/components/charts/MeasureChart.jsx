import React, { useMemo } from 'react';

import {
  CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

import { formatNumber, isNum } from '../../lib/format';
import { tokenColor } from '../../lib/theme';
import EmptyState from '../ui/EmptyState';

const SERIES = {
  temperature: { label: 'Température', unit: '°C', token: 'chart-temp', axis: 'temp' },
  humidity: { label: 'Humidité', unit: '%', token: 'chart-hum', axis: 'hum' },
  heating: { label: 'Chauffage', unit: '%', token: 'brand-strong', axis: 'pct' },
};

function tickFormatter(spanMs) {
  const withDay = spanMs > 36 * 3600 * 1000;
  const format = new Intl.DateTimeFormat('fr-FR', withDay
    ? { day: '2-digit', month: '2-digit', hour: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });
  return (value) => format.format(new Date(value));
}

const tooltipDate = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-control border border-line bg-surface px-3 py-2 text-caption shadow-pop">
      <p className="mb-1 font-medium text-ink">{tooltipDate.format(new Date(label))}</p>
      {payload.map((entry) => {
        const series = SERIES[entry.dataKey];
        return (
          <p key={entry.dataKey} className="flex items-center gap-2 text-ink-soft">
            <span className="h-2 w-2 rounded-full" style={{ background: entry.color }} />
            {series.label}
            <span className="num ml-auto pl-3 text-ink">{isNum(entry.value) ? `${formatNumber(entry.value)} ${series.unit}` : '—'}</span>
          </p>
        );
      })}
    </div>
  );
}

// Courbes température / humidité. points: [{ t: ms, temperature, humidity }].
// Une mesure manquante crée un trou dans la courbe : rien n'est interpolé.
export default function MeasureChart({ points, targets = {}, series = ['temperature', 'humidity'], height = 260, emptyText }) {
  const data = useMemo(() => points.filter((point) => isNum(point.t)).sort((a, b) => a.t - b.t), [points]);
  const hasData = data.some((point) => series.some((key) => isNum(point[key])));
  if (!hasData) {
    return (
      <div style={{ height }} className="flex items-center justify-center rounded-control border border-dashed border-line">
        <EmptyState compact title="Aucune mesure sur cette période" description={emptyText || 'Les courbes apparaîtront dès que le module aura transmis des mesures.'} />
      </div>
    );
  }
  const span = data[data.length - 1].t - data[0].t;
  const axisColor = tokenColor('ink-soft');
  const gridColor = tokenColor('line');
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-caption text-ink-soft" aria-hidden="true">
        {series.map((key) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ background: tokenColor(SERIES[key].token) }} />
            {SERIES[key].label} ({SERIES[key].unit})
          </span>
        ))}
        {(isNum(targets.temperature) || isNum(targets.humidity)) && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: tokenColor('chart-target') }} />
            Consigne
          </span>
        )}
      </div>
      <div style={{ height }} role="img" aria-label={`Courbes ${series.map((key) => SERIES[key].label.toLowerCase()).join(' et ')}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -8 }}>
            <CartesianGrid stroke={gridColor} vertical={false} />
            <XAxis
              dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']}
              tickFormatter={tickFormatter(span)} stroke={axisColor} fontSize={11} tickLine={false}
              axisLine={{ stroke: gridColor }} minTickGap={28}
            />
            {series.includes('temperature') && (
              <YAxis yAxisId="temp" stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} width={44}
                domain={[(min) => Math.floor((min - 0.3) * 2) / 2, (max) => Math.ceil((max + 0.3) * 2) / 2]}
                tickFormatter={(value) => `${formatNumber(value)}°`} />
            )}
            {series.includes('humidity') && (
              <YAxis yAxisId="hum" orientation={series.includes('temperature') ? 'right' : 'left'} stroke={axisColor}
                fontSize={11} tickLine={false} axisLine={false} width={40}
                domain={[(min) => Math.max(0, Math.floor(min - 3)), (max) => Math.min(100, Math.ceil(max + 3))]}
                tickFormatter={(value) => `${Math.round(value)}%`} />
            )}
            {series.includes('heating') && (
              <YAxis yAxisId="pct" stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} width={46}
                domain={[0, 100]} tickFormatter={(value) => `${value}%`} />
            )}
            <Tooltip content={<ChartTooltip />} />
            {series.includes('temperature') && isNum(targets.temperature) && (
              <ReferenceLine yAxisId="temp" y={targets.temperature} stroke={tokenColor('chart-target')} strokeDasharray="4 4" />
            )}
            {series.includes('humidity') && isNum(targets.humidity) && (
              <ReferenceLine yAxisId={series.includes('temperature') ? 'hum' : 'hum'} y={targets.humidity} stroke={tokenColor('chart-target')} strokeDasharray="2 4" />
            )}
            {series.map((key) => (
              <Line
                key={key} yAxisId={SERIES[key].axis} dataKey={key} stroke={tokenColor(SERIES[key].token)}
                strokeWidth={2} dot={false} activeDot={{ r: 3.5 }} connectNulls={false} isAnimationActive={false}
                type={key === 'heating' ? 'stepAfter' : 'monotone'}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
