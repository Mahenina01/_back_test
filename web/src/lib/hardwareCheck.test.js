import { describe, expect, it } from 'vitest';

import { hardwareCheck, wifiQuality } from './hardwareCheck';

const healthy = {
  temperature: 37.6, humidity: 55, target_temperature: 37.7, target_humidity: 50, heating_pwm: 40, heater_on: true,
  mixing_fan_on: false, humidifier_on: false, water_level_low: false, water_level_empty: false,
  motor_endstop_left: true, motor_endstop_right: false, motor_fault: false, wifi_rssi: -58,
};
const item = (result, key) => result.groups.flatMap((group) => group.items).find((entry) => entry.key === key);

describe('vérification du matériel', () => {
  it('couveuse saine : tout est bon', () => {
    const result = hardwareCheck({ reading: healthy, link: 'online', role: 'master' });
    expect(result.status).toBe('ok');
    expect(item(result, 'wifi').text).toContain('-58 dBm');
    expect(item(result, 'heater').test).toEqual(['hw_test', 'heater']);
  });

  it('signale sonde absente, contacts collés, réservoir vide et moteur bloqué', () => {
    const result = hardwareCheck({
      reading: { ...healthy, sensor_fault: true, motor_endstop_right: true, water_level_empty: true, motor_fault: true },
      link: 'online', role: 'master',
    });
    expect(result.status).toBe('fail');
    expect(item(result, 'dht').status).toBe('fail');
    expect(item(result, 'endstops').status).toBe('fail');
    expect(item(result, 'water').status).toBe('fail');
    expect(item(result, 'motor').status).toBe('fail');
  });

  it('chauffage à fond sans effet : défaut', () => {
    const result = hardwareCheck({ reading: { ...healthy, temperature: 34, temp_low_alarm: true, heating_pwm: 100 }, link: 'online' });
    expect(item(result, 'heater').status).toBe('fail');
  });

  it('horloge décalée et Wi-Fi faible', () => {
    const readingAt = '2026-12-10T12:00:00Z';
    const result = hardwareCheck({
      reading: { ...healthy, device_time: Date.parse(readingAt) / 1000 - 7200, wifi_rssi: -75 }, readingAt, link: 'online', role: 'master',
    });
    expect(item(result, 'clock').status).toBe('warn');
    expect(item(result, 'wifi').status).toBe('warn');
  });

  it('un SLAVE passe par son MASTER ; sans mesure : inconnu', () => {
    expect(item(hardwareCheck({ reading: healthy, link: 'online', role: 'slave' }), 'wifi').status).toBe('ok');
    expect(hardwareCheck({ reading: null, link: 'module_offline' }).status).toBe('fail');
    expect(wifiQuality(-85).status).toBe('fail');
  });
});
