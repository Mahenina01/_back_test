import { isNum } from '../../lib/format';

// Interprétation commune (ONLINE / OFFLINE) d'une mesure brute du module
// (champs du firmware : temperature, humidity, heater_on, ...).
export function temperatureStatus(reading) {
  if (!reading) return null;
  if (reading.sensor_fault) return { tone: 'crit', label: 'Sonde en défaut' };
  if (reading.temp_high_alarm) return { tone: 'crit', label: 'Trop chaud' };
  if (reading.temp_low_alarm) return { tone: 'crit', label: 'Trop froid' };
  if (!isNum(reading.temperature)) return null;
  if (isNum(reading.target_temperature) && Math.abs(reading.temperature - reading.target_temperature) > 0.5) {
    return { tone: 'warn', label: reading.temperature > reading.target_temperature ? 'Au-dessus' : 'En dessous' };
  }
  return { tone: 'ok', label: 'Normale' };
}

export function humidityStatus(reading) {
  if (!reading || reading.sensor_fault || !isNum(reading.humidity)) return null;
  if (isNum(reading.target_humidity) && Math.abs(reading.humidity - reading.target_humidity) > 5) {
    return { tone: 'warn', label: reading.humidity > reading.target_humidity ? 'Élevée' : 'Basse' };
  }
  return { tone: 'ok', label: 'Normale' };
}

const onOff = (value, on = 'En marche', off = 'Arrêté') => (
  value === true ? { tone: 'ok', label: on } : value === false ? { tone: 'idle', label: off } : null
);

// Liste des équipements avec un état TEXTUEL (la couleur n'est qu'un appui).
export function equipmentRows(reading) {
  const r = reading || {};
  const water = r.water_level_empty ? { tone: 'crit', label: 'Réservoir vide' }
    : r.water_level_low ? { tone: 'warn', label: 'Niveau bas' }
      : r.water_level_low === false ? { tone: 'ok', label: 'Suffisant' } : null;
  const turning = r.motor_fault ? { tone: 'crit', label: 'Défaut moteur' }
    : r.motor_running ? { tone: 'info', label: 'Retournement en cours' }
      : r.turn_auto === true ? { tone: 'ok', label: `Auto · toutes les ${r.turn_interval_h ?? '?'} h` }
        : r.turn_auto === false ? { tone: 'idle', label: 'Manuel' } : null;
  return [
    { key: 'heater', label: 'Chauffage', state: onOff(r.heater_on, 'Actif', 'Au repos'), detail: isNum(r.heating_pwm) ? `Puissance ${r.heating_pwm} %` : null },
    { key: 'fan', label: 'Ventilation (brassage)', state: onOff(r.mixing_fan_on) },
    { key: 'humidifier', label: 'Humidificateur', state: onOff(r.humidifier_on) },
    { key: 'pump', label: 'Pompe à eau', state: onOff(r.pump_on) },
    { key: 'turning', label: 'Retournement des œufs', state: turning },
    { key: 'water', label: "Niveau d'eau", state: water },
    { key: 'sensor', label: 'Sonde température / humidité', state: r.sensor_fault === true ? { tone: 'crit', label: 'En défaut' } : r.sensor_fault === false ? { tone: 'ok', label: 'Fonctionnelle' } : null },
  ];
}
