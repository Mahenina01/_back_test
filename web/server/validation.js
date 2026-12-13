import { validProfileAction } from '../src/lib/profileCommand.js';

export { profileCommandAction } from '../src/lib/profileCommand.js';

// Contrat de données firmware ↔ API. Doit rester aligné sur :
//  - src/gateway_link.cpp (JSON envoyé par le MASTER) ;
//  - src/commands.cpp (commandes exécutées par chaque module).

export class ApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HARDWARE_ID_PATTERN = /^[0-9A-F]{12}$/;
export const DEVICE_ONLINE_WINDOW_MS = 60000;   // MASTER : synchro toutes les 5 s ; « interrompue » après 1 min sans synchro
export const COMMAND_REDELIVERY_SECONDS = 30;   // renvoi au MASTER faute de confirmation
export const COMMAND_REPOLL_SECONDS = 60;       // interrogation d'une commande reçue restée sans résultat
export const COMMAND_MAX_DELIVERIES = 5;
export const COMMAND_TTL_SECONDS = 300;         // action ponctuelle jamais exécutée en retard
export const COMMAND_RESULT_TIMEOUT_SECONDS = 600; // reçue par le SLAVE mais sans résultat
// Actions ponctuelles : les exécuter longtemps après la demande serait dangereux.
// Les réglages restent livrés au retour du module pour éviter une désynchronisation.
export const EXPIRING_ACTUATORS = ['turning_motor', 'pump', 'reboot', 'factory_reset', 'hw_test'];
// Entretien à distance : l'action est un jeton fixé par le serveur à la
// création (la couveuse ne l'exécute qu'une fois, même relivrée après son
// redémarrage).
export const SYSTEM_ACTUATORS = ['reboot', 'factory_reset'];
export const MODULE_NAME_MAX_BYTES = 24; // src/core/mesh_protocol.h kMaxNameLen

// Ordre des états d'une commande ; un état ne peut jamais régresser.
export const COMMAND_STATES = ['pending', 'delivered', 'received', 'executing', 'acknowledged', 'failed', 'expired'];
export const FINAL_COMMAND_STATES = ['acknowledged', 'failed', 'expired'];
export const DEVICE_REPORTABLE_STATES = ['received', 'executing', 'acknowledged', 'failed'];

const DEVICE_BOOLEAN_FIELDS = [
  'heater_on', 'mixing_fan_on', 'extraction_fan_on', 'humidifier_on', 'pump_on',
  'debug_led_on', 'water_level_low', 'water_level_empty', 'motor_endstop_left',
  'motor_endstop_right', 'motor_running', 'motor_fault', 'temp_high_alarm',
  'temp_low_alarm', 'turn_auto', 'phase_auto',
];
const DEVICE_NUMBER_FIELDS = {
  target_temperature: [0, 60],
  target_humidity: [0, 100],
  turn_interval_h: [0, 24],
  phase: [0, 2],
  incubation_day: [0, 1000],
  next_turn_s: [0, 172800],
  device_time: [0, 4102444800],
  uptime_s: [0, 4294967295],
  wifi_rssi: [-127, 0],
  fan_mode: [0, 2], // 0 automatique, 1 marche forcée, 2 arrêt forcé
};

export function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function requireUuid(value, message) {
  if (!isUuid(value)) throw new ApiError(404, message);
  return value;
}

export function normalizeHardwareId(value) {
  if (typeof value !== 'string') return null;
  const hw = value.replace(/[:\-\s]/g, '').toUpperCase();
  return HARDWARE_ID_PATTERN.test(hw) ? hw : null;
}

// CLOUD_INCUBATOR_ID annoncé par un module (UUID, comparé en minuscules).
export function normalizeIncubatorId(value) {
  return isUuid(value) ? value.toLowerCase() : null;
}

// Numéro saisi par l'utilisateur : tirets, espaces et casse indifférents
// (32 chiffres hexadécimaux), rendu sous la forme canonique d'un UUID.
export function parseCouveuseNumber(value) {
  if (typeof value !== 'string') return null;
  const hex = value.replace(/[\s-]/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Numéro court affiché par la couveuse : « INCUB- » suivi des 6 derniers
// chiffres hexadécimaux de son adresse (hardware_id). Renvoie ces 6 chiffres.
export function parseShortNumber(value) {
  if (typeof value !== 'string') return null;
  const match = /^\s*(?:INCUB[\s-]*)?([0-9A-F]{6})\s*$/i.exec(value);
  return match ? match[1].toUpperCase() : null;
}

export function couveuseNumber(hardwareId) {
  return typeof hardwareId === 'string' && hardwareId.length >= 6 ? `INCUB-${hardwareId.slice(-6).toUpperCase()}` : null;
}

export function isOnline(timestamp, windowMs = DEVICE_ONLINE_WINDOW_MS) {
  return Boolean(timestamp && Date.now() - new Date(timestamp).getTime() < windowMs);
}

// Valide une mesure et ne conserve que les champs connus : le corps reçu
// n'est jamais stocké tel quel.
export function readingFromDevice(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Mesure capteur invalide.');
  }
  const invalid = (field) => new ApiError(400, `Mesure capteur invalide (${field}).`);
  if (body.sensor_fault !== undefined && typeof body.sensor_fault !== 'boolean') throw invalid('sensor_fault');
  const sensorFault = body.sensor_fault === true;

  const heatingPwm = Number(body.heating_pwm);
  if (!Number.isFinite(heatingPwm) || heatingPwm < 0 || heatingPwm > 100) throw invalid('heating_pwm');

  const reading = { sensor_fault: sensorFault, heating_pwm: heatingPwm };
  if (sensorFault) {
    // Pas de valeur fictive (0 °C) dans l'historique quand la sonde est en défaut.
    reading.temperature = null;
    reading.humidity = null;
  } else {
    const { temperature, humidity } = body;
    if (typeof temperature !== 'number' || !Number.isFinite(temperature)
      || temperature < -20 || temperature > 80) throw invalid('temperature');
    if (typeof humidity !== 'number' || !Number.isFinite(humidity)
      || humidity < 0 || humidity > 100) throw invalid('humidity');
    reading.temperature = temperature;
    reading.humidity = humidity;
  }

  // Champs complémentaires : une valeur aberrante est ignorée (et signalée)
  // au lieu de faire perdre la mesure entière.
  const ignored = [];
  for (const field of DEVICE_BOOLEAN_FIELDS) {
    if (body[field] === undefined) continue;
    if (typeof body[field] === 'boolean') reading[field] = body[field];
    else ignored.push(field);
  }
  for (const [field, [min, max]] of Object.entries(DEVICE_NUMBER_FIELDS)) {
    const value = body[field];
    if (value === undefined || value === null) continue;
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) {
      reading[field] = value;
    } else {
      ignored.push(field);
    }
  }
  if (body.fw_version !== undefined) {
    if (typeof body.fw_version === 'string' && body.fw_version.length <= 32) reading.fw_version = body.fw_version;
    else ignored.push('fw_version');
  }
  if (ignored.length) reading.ignored_fields = ignored;
  return reading;
}

// Nom enregistré sur la couveuse (écran, réseau local) : mêmes règles que
// core::validName (2 à 24 octets UTF-8, ni guillemet, ni barre oblique
// inverse, ni caractère de contrôle, sans espace final).
export function isValidModuleName(value) {
  if (typeof value !== 'string' || value !== value.trimEnd() || value.trim().length < 2) return false;
  if (Buffer.byteLength(value, 'utf8') > MODULE_NAME_MAX_BYTES) return false;
  for (const char of value) {
    const code = char.codePointAt(0);
    if (code < 0x20 || code === 0x7f || char === '"' || char === '\\') return false;
  }
  return true;
}

const ON_OFF = ['on', 'off'];
const COMMAND_RULES = {
  pump: (action) => ON_OFF.includes(action),
  turning_motor: (action) => action === 'trigger',
  mixing_fan: (action) => ['on', 'off', 'auto'].includes(action),
  debug_led: (action) => ON_OFF.includes(action),
  turn_auto: (action) => ON_OFF.includes(action),
  phase_auto: (action) => ON_OFF.includes(action),
  turn_interval: (action) => /^\d{1,2}$/.test(action) && Number(action) >= 1 && Number(action) <= 24,
  temp_setpoint: (action) => /^\d{2}(\.\d)?$/.test(action) && Number(action) >= 30 && Number(action) <= 40,
  hum_setpoint: (action) => /^\d{2}$/.test(action) && Number(action) >= 30 && Number(action) <= 90,
  set_time: (action) => /^\d{10}$/.test(action)
    && Number(action) >= 1577836800 && Number(action) <= 4102444800,
  reboot: (action) => /^\d{10}$/.test(action),
  factory_reset: (action) => /^\d{10}$/.test(action),
  set_name: isValidModuleName,
  profile: validProfileAction,
  hw_test: (action) => ['heater', 'fan', 'humidifier'].includes(action),
  profile_name: isValidModuleName,
  cycle: (action) => action === 'stop' || (/^\d{10}$/.test(action)
    && Number(action) >= 1577836800 && Number(action) <= 4102444800),
};

export function validateCommand(actuator, action) {
  const rule = COMMAND_RULES[actuator];
  if (!rule) throw new ApiError(400, 'Commande non prise en charge par le firmware.');
  if (typeof action !== 'string' || !rule(action)) {
    throw new ApiError(400, 'Valeur de commande invalide.');
  }
}
