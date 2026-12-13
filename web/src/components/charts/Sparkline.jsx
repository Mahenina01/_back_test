import React, { useId } from 'react';

import { tokenColor } from '../../lib/theme';

// Courbe lissée (Catmull-Rom -> Bézier) passant par tous les points.
function smoothPath(points) {
  if (points.length < 2) return '';
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

// Petite courbe de tendance décorative (la valeur exacte est affichée à côté).
// `target` : consigne, tracée en pointillés pour voir l'écart.
export default function Sparkline({ values, target, color = 'chart-temp', height = 40, className }) {
  const gradientId = useId();
  const data = (values || []).filter((value) => Number.isFinite(value));
  if (data.length < 2) return <div className={className} style={{ height }} aria-hidden="true" />;

  const width = 300;
  const pad = 4;
  const withTarget = Number.isFinite(target) ? [...data, target] : data;
  const min = Math.min(...withTarget);
  const max = Math.max(...withTarget);
  const span = max - min || 1;
  const points = data.map((value, index) => [
    (index / (data.length - 1)) * (width - pad * 2) + pad,
    height - pad - ((value - min) / span) * (height - pad * 2),
  ]);
  const line = smoothPath(points);
  const last = points[points.length - 1];
  const stroke = tokenColor(color);
  const targetY = Number.isFinite(target) ? height - pad - ((target - min) / span) * (height - pad * 2) : null;

  return (
    <div className={`relative ${className ?? ''}`} style={{ height }} aria-hidden="true">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="h-full w-full overflow-visible">
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={tokenColor(color, 0.22)} />
            <stop offset="100%" stopColor={tokenColor(color, 0)} />
          </linearGradient>
        </defs>
        <path d={`${line} L${last[0]},${height} L${points[0][0]},${height} Z`} fill={`url(#${gradientId})`} />
        {targetY !== null && (
          <line x1={0} x2={width} y1={targetY} y2={targetY} stroke={tokenColor('chart-target')} strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        )}
        <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* Point final en HTML : reste rond quelle que soit la largeur. */}
      <span
        className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface"
        style={{ left: `${(last[0] / width) * 100}%`, top: `${(last[1] / height) * 100}%`, background: stroke }}
      />
    </div>
  );
}

// Anneau de progression : part de la consigne atteinte.
export function Ring({ ratio, color = 'chart-temp', size = 40, stroke = 5, label }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="flex-shrink-0 -rotate-90">
      <title>{label}</title>
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={tokenColor('surface-sunken')} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={tokenColor(color)}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - clamped)}
      />
    </svg>
  );
}
