import { describe, expect, it } from 'vitest';

import { fanDisplay, fanModeOf, lastFanCommand } from './useFanMode';

describe('fanModeOf', () => {
  it('traduit le mode envoyé par la couveuse', () => {
    expect(fanModeOf({ fan_mode: 0 })).toBe('auto');
    expect(fanModeOf({ fan_mode: 1 })).toBe('on');
    expect(fanModeOf({ fan_mode: 2 })).toBe('off');
  });
  it('inconnu si la couveuse ne l’envoie pas', () => {
    expect(fanModeOf({})).toBeNull();
    expect(fanModeOf(null)).toBeNull();
    expect(fanModeOf({ fan_mode: 7 })).toBeNull();
  });
});

describe('fanDisplay', () => {
  const wanted = { mode: 'on', before: 'auto' };
  it('sans demande : le mode signalé', () => {
    expect(fanDisplay('off', null, undefined)).toEqual({ value: 'off', keep: false });
  });
  it('pendant et après l’envoi, jusqu’à la confirmation par la couveuse', () => {
    expect(fanDisplay('auto', wanted, 'pending').value).toBe('on');
    expect(fanDisplay('auto', wanted, 'acknowledged').value).toBe('on');
    expect(fanDisplay('auto', wanted, undefined).value).toBe('on'); // état de la commande effacé, mesure pas encore reçue
    expect(fanDisplay('on', wanted, undefined)).toEqual({ value: 'on', keep: false });
  });
  it('abandonne la demande si la commande échoue ou si la couveuse change ailleurs', () => {
    expect(fanDisplay('auto', wanted, 'failed')).toEqual({ value: 'auto', keep: false });
    expect(fanDisplay('off', wanted, 'acknowledged')).toEqual({ value: 'off', keep: false });
  });
});

describe('lastFanCommand', () => {
  it('prend la dernière commande du ventilateur confirmée', () => {
    expect(lastFanCommand([
      { actuator: 'pump', action: 'on', status: 'acknowledged' },
      { actuator: 'mixing_fan', action: 'off', status: 'failed' },
      { actuator: 'mixing_fan', action: 'on', status: 'acknowledged' },
      { actuator: 'mixing_fan', action: 'auto', status: 'acknowledged' },
    ])).toBe('on');
    expect(lastFanCommand([])).toBeNull();
    expect(lastFanCommand(null)).toBeNull();
  });
});
