import { describe, expect, it } from 'vitest';

import { flow, randomKey, validInstallKey } from './wizardModel';

describe('assistant « Ajouter une couveuse »', () => {
  it('ne demande le Wi-Fi de la ferme qu’au MASTER', () => {
    expect(flow({ role: 'master' })).toEqual(['identity', 'power', 'connect', 'wifi', 'apply', 'back', 'done']);
    expect(flow({ role: 'slave' })).toEqual(['identity', 'power', 'connect', 'apply', 'back', 'done']);
  });

  it('génère une clé d’installation acceptée par le firmware', () => {
    const key = randomKey();
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(validInstallKey(key)).toBe(true);
    expect(randomKey()).not.toBe(key);
  });

  it('refuse une clé nulle, courte ou non hexadécimale', () => {
    expect(validInstallKey('0'.repeat(64))).toBe(false);
    expect(validInstallKey('ab'.repeat(31))).toBe(false);
    expect(validInstallKey('zz'.repeat(32))).toBe(false);
    expect(validInstallKey(` ${'AB'.repeat(32)} `)).toBe(true);
  });
});
