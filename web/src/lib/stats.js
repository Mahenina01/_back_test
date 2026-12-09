import { isNum } from './format';

// Statistiques calculées uniquement sur les mesures présentes.
// Tendance pour les petites courbes : moyennes par tranche (15 min par défaut)
// sur les `hours` dernières heures, mesures valides seulement. Même forme que
// la réponse du serveur (/telemetry/trend) : [{ timestamp, temperature, humidity }].
export function bucketTrend(rows, { now = Date.now(), hours = 12, bucketMs = 15 * 60000 } = {}) {
  const since = now - hours * 3600e3;
  const buckets = new Map();
  for (const row of rows || []) {
    const t = row.t ?? new Date(row.timestamp).getTime();
    if (!Number.isFinite(t) || t < since || row.sensor_fault) continue;
    const key = Math.floor(t / bucketMs) * bucketMs;
    const bucket = buckets.get(key) ?? { temperature: [], humidity: [] };
    if (Number.isFinite(row.temperature)) bucket.temperature.push(row.temperature);
    if (Number.isFinite(row.humidity)) bucket.humidity.push(row.humidity);
    buckets.set(key, bucket);
  }
  const mean = (values) => (values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null);
  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([key, bucket]) => ({ timestamp: new Date(key).toISOString(), temperature: mean(bucket.temperature), humidity: mean(bucket.humidity) }));
}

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
