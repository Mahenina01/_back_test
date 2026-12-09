import { isNum } from './format';

// Statistiques calculées uniquement sur les mesures présentes.
export function seriesStats(points, key) {
  const values = points.map((point) => point[key]).filter(isNum);
  if (!values.length) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return { min: Math.min(...values), max: Math.max(...values), avg: sum / values.length, count: values.length };
}

// Part des mesures dans la tolérance autour de la consigne enregistrée AVEC la mesure.
export function inTolerance(points, key, targetKey, tolerance) {
  const usable = points.filter((point) => isNum(point[key]) && isNum(point[targetKey]));
  if (!usable.length) return null;
  const ok = usable.filter((point) => Math.abs(point[key] - point[targetKey]) <= tolerance).length;
  return { ratio: ok / usable.length, count: usable.length };
}

// Interruptions de données plus longues que `gapMs` (coupure, module éteint).
export function findGaps(points, gapMs) {
  const sorted = points.map((point) => point.t).filter(isNum).sort((a, b) => a - b);
  const gaps = [];
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index] - sorted[index - 1] > gapMs) gaps.push({ from: sorted[index - 1], to: sorted[index] });
  }
  return gaps;
}
