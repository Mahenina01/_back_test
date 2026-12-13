// Écart entre la mesure et la consigne, et sa gravité, pour qu'un écart
// important se voie d'un coup d'œil (« −6,3 °C » en rouge).
export const GAP_THRESHOLDS = {
  temperature: { warn: 0.5, crit: 1.5 }, // °C
  humidity: { warn: 5, crit: 10 },        // points de %
};

export function setpointGap(value, target, { warn, crit }) {
  if (!Number.isFinite(value) || !Number.isFinite(target)) return null;
  const delta = value - target;
  const size = Math.abs(delta);
  const tone = size >= crit ? 'crit' : size >= warn ? 'warn' : 'ok';
  return { delta, tone };
}

// « +0,4 °C », « −6,3 °C » (vrai signe moins), « 0 % ».
export function formatGap(delta, digits, unit) {
  const rounded = Number(delta.toFixed(digits));
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${Math.abs(rounded).toFixed(digits).replace('.', ',')} ${unit}`;
}
