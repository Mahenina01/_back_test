import { describe, expect, it } from 'vitest';

import {
  formatDuration, formatHum, formatMac, formatRelative, formatTemp, shortId,
} from './format';

describe('format', () => {
  it('n’invente jamais de valeur', () => {
    expect(formatTemp(null)).toBe('—');
    expect(formatTemp(Number.NaN)).toBe('—');
    expect(formatHum(undefined)).toBe('—');
    expect(formatRelative(null)).toBe('jamais');
  });
  it('formate en français', () => {
    expect(formatTemp(37.66)).toBe('37,7 °C');
    expect(formatHum(55.4)).toBe('55 %');
    expect(formatMac('24d7eb0a1b2c')).toBe('24:D7:EB:0A:1B:2C');
    expect(shortId('A1B2C3D4-0000-4000-8000-000000000001')).toBe('a1b2c3d4');
    expect(shortId(null)).toBe('—');
    expect(formatRelative(Date.now() - 120000)).toBe('il y a 2 min');
  });
});

describe('compte à rebours compact', () => {
  it('omet les secondes au-delà d’une minute', () => {
    expect(formatDuration(3545, { compact: true })).toBe('59 min');
    expect(formatDuration(42, { compact: true })).toBe('0 min 42 s');
    expect(formatDuration(3900, { compact: true })).toBe('1 h 05 min');
  });
});
