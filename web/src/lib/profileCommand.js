// Profil d'incubation envoyé à la couveuse (ordre « profile », lu par
// src/profile.cpp Profiles::parse) : « jours,temp×10,éclosion×10,hum1,hum2,
// arrêt,intervalle ». Température d'incubation = milieu de la plage,
// éclosion = bas de la plage, humidités = milieu des plages.
// Partagé par le serveur (validation, démarrage d'un cycle) et le site.

export function validProfileAction(action) {
  const match = /^(\d{1,2}),(\d{3}),(\d{3}),(\d{2}),(\d{2}),(\d{1,2}),(\d{1,2})$/.exec(String(action));
  if (!match) return false;
  const [days, temp, hatch, hum1, hum2, stop, turn] = match.slice(1).map(Number);
  return days >= 1 && days <= 60 && temp >= 300 && temp <= 400 && hatch >= 300 && hatch <= 400
    && hum1 >= 30 && hum1 <= 90 && hum2 >= 30 && hum2 <= 90 && stop >= 1 && stop <= days && turn >= 1 && turn <= 24;
}

// payload : champs du profil (duration_days, temp_min, temp_max,
// humidity_phase1_min/max, humidity_phase2_min/max, turning_stop_day,
// turn_interval_h). Renvoie null si le profil sort des limites de la couveuse.
export function profileCommandAction(payload) {
  const min = Number(payload.temp_min);
  const max = Number(payload.temp_max);
  const mid = (a, b) => Math.round((Number(a) + Number(b)) / 2);
  const action = [
    Math.round(Number(payload.duration_days)),
    Math.round(((min + max) / 2) * 10),
    Math.round(min * 10),
    mid(payload.humidity_phase1_min, payload.humidity_phase1_max),
    mid(payload.humidity_phase2_min, payload.humidity_phase2_max),
    Math.round(Number(payload.turning_stop_day)),
    Math.round(Number(payload.turn_interval_h ?? 1)),
  ].join(',');
  return validProfileAction(action) ? action : null;
}

// Profils intégrés à la couveuse (src/profile.cpp), dans le même ordre.
export const BUILTIN_PROFILES = [
  { name: 'Poule', duration_days: 21, temp_min: 37.5, temp_max: 37.8, humidity_phase1_min: 45, humidity_phase1_max: 55, humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 18, turn_interval_h: 1 },
  { name: 'Canard', duration_days: 28, temp_min: 37.3, temp_max: 37.6, humidity_phase1_min: 55, humidity_phase1_max: 60, humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 25, turn_interval_h: 1 },
  { name: 'Canard de Barbarie', duration_days: 35, temp_min: 37.3, temp_max: 37.6, humidity_phase1_min: 55, humidity_phase1_max: 60, humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 32, turn_interval_h: 1 },
  { name: 'Caille', duration_days: 18, temp_min: 37.5, temp_max: 37.8, humidity_phase1_min: 45, humidity_phase1_max: 55, humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 15, turn_interval_h: 1 },
  { name: 'Pintade', duration_days: 28, temp_min: 37.5, temp_max: 37.8, humidity_phase1_min: 45, humidity_phase1_max: 55, humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 25, turn_interval_h: 1 },
  { name: 'Dinde', duration_days: 28, temp_min: 37.5, temp_max: 37.7, humidity_phase1_min: 50, humidity_phase1_max: 55, humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 25, turn_interval_h: 1 },
  { name: 'Oie', duration_days: 30, temp_min: 37.3, temp_max: 37.5, humidity_phase1_min: 55, humidity_phase1_max: 60, humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 27, turn_interval_h: 1 },
];
