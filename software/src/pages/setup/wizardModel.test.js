import { describe, expect, it } from 'vitest';

import {
  apNameError, apPassError, defaultMaster, flow, randomKey, suggestApName, validInstallKey,
} from './wizardModel';

describe('assistant « Ajouter une couveuse »', () => {
  it('ne demande le réseau qu’au MASTER : un SLAVE n’a rien à saisir', () => {
    expect(flow({ role: 'master' })).toEqual(['identity', 'power', 'connect', 'network', 'apply', 'back', 'done']);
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

  it('rattache le SLAVE au MASTER connecté, ou au seul MASTER connu', () => {
    const masters = [{ uid: 'a', name: 'A' }, { uid: 'b', name: 'B' }];
    expect(defaultMaster(masters, 'b')).toBe('b');
    expect(defaultMaster(masters, null)).toBe('');
    expect(defaultMaster([masters[0]], null)).toBe('a');
    expect(defaultMaster([], null)).toBe('');
  });

  it('valide le nom et le mot de passe du point d’accès comme le firmware', () => {
    expect(apNameError('Couveuse Ferme')).toBe('');
    expect(apNameError('Élevage')).not.toBe('');
    expect(apNameError('x'.repeat(33))).not.toBe('');
    expect(apPassError('')).toBe('');
    expect(apPassError('court')).not.toBe('');
    expect(apPassError('motdepasse1')).toBe('');
    expect(suggestApName('Bâtiment A')).toBe('Couveuse Batiment A');
  });
});
