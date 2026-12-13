import { describe, expect, it } from 'vitest';

import { DEFAULT_PROFILES } from './defaultProfiles.js';
import { BUILTIN_PROFILES } from '../src/lib/profileCommand.js';
import { profileCommandAction, readingFromDevice, validateCommand } from './validation.js';

describe('profil envoyé à la couveuse', () => {
  it('traduit chaque profil par défaut en ordre « profile » valide', () => {
    const poule = DEFAULT_PROFILES.find((profile) => profile.name === 'Poule');
    expect(profileCommandAction(poule)).toBe('21,377,375,50,70,18,1');
    for (const profile of DEFAULT_PROFILES) {
      const action = profileCommandAction(profile);
      expect(action).not.toBeNull();
      expect(() => validateCommand('profile', action)).not.toThrow();
    }
  });

  it('profils intégrés de la couveuse = profils par défaut du compte', () => {
    expect(BUILTIN_PROFILES.map(profileCommandAction)).toEqual(DEFAULT_PROFILES.map(profileCommandAction));
    expect(BUILTIN_PROFILES.map((profile) => profile.name)).toEqual(DEFAULT_PROFILES.map((profile) => profile.name));
  });

  it('refuse un profil hors limites', () => {
    expect(() => validateCommand('profile', '21,377,375,50,70,25,1')).toThrow(); // arrêt après la fin
    expect(() => validateCommand('profile', '21,450,375,50,70,18,1')).toThrow();
    expect(profileCommandAction({ duration_days: 21, temp_min: 37.5, temp_max: 37.8, humidity_phase1_min: 45,
      humidity_phase1_max: 55, humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 18, turn_interval_h: 0 })).toBeNull();
  });

  it('accepte le nom du profil et l’ordre de début', () => {
    expect(() => validateCommand('profile_name', 'Canard de Barbarie')).not.toThrow();
    expect(() => validateCommand('cycle', 'stop')).not.toThrow();
  });
});

describe('mode du ventilateur reçu de la couveuse', () => {
  it('garde fan_mode 0, 1 ou 2 et ignore une valeur invalide', () => {
    for (const mode of [0, 1, 2]) {
      expect(readingFromDevice({ temperature: 37.5, humidity: 55, sensor_fault: false, heating_pwm: 40, fan_mode: mode }).fan_mode).toBe(mode);
    }
    const bad = readingFromDevice({ temperature: 37.5, humidity: 55, sensor_fault: false, heating_pwm: 40, fan_mode: 5 });
    expect(bad.fan_mode).toBeUndefined();
    expect(bad.ignored_fields).toEqual(["fan_mode"]);
  });
});
