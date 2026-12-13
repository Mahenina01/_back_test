import { describe, expect, it } from 'vitest';

import { formatGap, GAP_THRESHOLDS, setpointGap } from './setpoint';

describe('écart à la consigne', () => {
  it('classe l’écart de température', () => {
    expect(setpointGap(31.4, 37.7, GAP_THRESHOLDS.temperature)).toMatchObject({ tone: 'crit' });
    expect(setpointGap(37.0, 37.7, GAP_THRESHOLDS.temperature).tone).toBe('warn');
    expect(setpointGap(37.6, 37.7, GAP_THRESHOLDS.temperature).tone).toBe('ok');
    expect(setpointGap(null, 37.7, GAP_THRESHOLDS.temperature)).toBeNull();
  });
  it('classe l’écart d’humidité', () => {
    expect(setpointGap(73, 55, GAP_THRESHOLDS.humidity).tone).toBe('crit');
    expect(setpointGap(58, 55, GAP_THRESHOLDS.humidity).tone).toBe('ok');
  });
  it('écrit l’écart avec son signe', () => {
    expect(formatGap(31.4 - 37.7, 1, '°C')).toBe('−6,3 °C');
    expect(formatGap(0.44, 1, '°C')).toBe('+0,4 °C');
    expect(formatGap(0.02, 0, '%')).toBe('0 %');
  });
});
