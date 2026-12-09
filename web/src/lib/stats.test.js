import { describe, expect, it } from 'vitest';

import {
  bucketTrend, findGaps, inTolerance, seriesStats,
} from './stats';

describe('bucketTrend', () => {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0);
  it('moyenne par tranche de 15 min et ignore les mesures anciennes ou en défaut', () => {
    const rows = [
      { t: now - 13 * 3600e3, temperature: 20, humidity: 10 },
      { t: now - 20 * 60000, temperature: 37.4, humidity: 56 },
      { t: now - 19 * 60000, temperature: 37.8, humidity: null },
      { t: now - 18 * 60000, temperature: 99, humidity: 99, sensor_fault: true },
      { t: now - 2 * 60000, temperature: 37.6, humidity: 58 },
    ];
    expect(bucketTrend(rows, { now })).toEqual([
      { timestamp: new Date(now - 30 * 60000).toISOString(), temperature: 37.6, humidity: 56 },
      { timestamp: new Date(now - 15 * 60000).toISOString(), temperature: 37.6, humidity: 58 },
    ]);
  });
});

describe('stats', () => {
  const points = [
    { t: 0, temperature: 37.5, target_temperature: 37.7 },
    { t: 60000, temperature: null, target_temperature: 37.7 },
    { t: 120000, temperature: 38.5, target_temperature: 37.7 },
    { t: 3720000, temperature: 37.7 },
  ];
  it('ignore les valeurs absentes', () => {
    expect(seriesStats(points, 'temperature')).toMatchObject({ min: 37.5, max: 38.5, count: 3 });
    expect(seriesStats([{ temperature: null }], 'temperature')).toBeNull();
  });
  it('mesure la tenue de consigne avec la consigne de chaque mesure', () => {
    expect(inTolerance(points, 'temperature', 'target_temperature', 0.5)).toEqual({ ratio: 0.5, count: 2 });
  });
  it('détecte les interruptions', () => {
    expect(findGaps(points, 15 * 60000)).toEqual([{ from: 120000, to: 3720000 }]);
  });
});
