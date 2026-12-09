import { describe, expect, it } from 'vitest';

import { findGaps, inTolerance, seriesStats } from './stats';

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
