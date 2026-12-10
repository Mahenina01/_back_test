// Profils d'incubation proposés à chaque compte : ajoutés à l'inscription, et
// une fois aux comptes existants (migration 6). Ce sont des profils ordinaires :
// le compte peut les modifier ou les supprimer, ils ne reviennent pas.
// Valeurs de départ, à ajuster selon la couveuse et la race. Le retournement
// a lieu chaque jour jusqu'au jour d'arrêt ; la 2e plage d'humidité s'applique
// à l'éclosion (après l'arrêt du retournement).
// Intervalle de retournement (turn_interval_h), envoyé à la couveuse au début
// du cycle : 1 h pour toutes les espèces. Les guides de vulgarisation donnent
// un minimum de 3 à 5 retournements par jour (nombre impair) ; 24 par jour est
// la norme des couveuses professionnelles et donne la meilleure éclosion
// (pertes mesurées à 12, 6 et 3 par jour). Aucune source ne justifie un
// intervalle différent selon l'espèce : seul le jour d'arrêt change.
import { randomUUID } from 'node:crypto';

export const DEFAULT_TURN_INTERVAL_H = 1;

function profile(name, duration, [tempMin, tempMax], [phase1Min, phase1Max], [phase2Min, phase2Max], turningStopDay,
  turnIntervalH = DEFAULT_TURN_INTERVAL_H) {
  return {
    name,
    duration_days: duration,
    temp_min: tempMin,
    temp_max: tempMax,
    humidity_phase1_min: phase1Min,
    humidity_phase1_max: phase1Max,
    humidity_phase2_min: phase2Min,
    humidity_phase2_max: phase2Max,
    turning_stop_day: turningStopDay,
    turning_days: Array.from({ length: turningStopDay }, (_, index) => index + 1),
    turn_interval_h: turnIntervalH,
  };
}

export const DEFAULT_PROFILES = [
  // ~21 jours ; 37,5-37,8 °C ; 45-55 % puis 65-75 % les 3 derniers jours ; arrêt vers le 18e jour.
  profile('Poule', 21, [37.5, 37.8], [45, 55], [65, 75], 18),
  // ~28 jours (canards domestiques) ; ~37,5 °C ; 55-60 % puis 65-75 % ; arrêt 2 à 3 jours avant l'éclosion.
  profile('Canard', 28, [37.3, 37.6], [55, 60], [65, 75], 25),
  // Canard musqué : 35 jours (34 à 36).
  profile('Canard de Barbarie', 35, [37.3, 37.6], [55, 60], [65, 75], 32),
  // Caille du Japon : ~17-18 jours.
  profile('Caille', 18, [37.5, 37.8], [45, 55], [65, 75], 15),
  // Pintade : ~26-28 jours.
  profile('Pintade', 28, [37.5, 37.8], [45, 55], [65, 75], 25),
  // Dinde : ~28 jours.
  profile('Dinde', 28, [37.5, 37.7], [50, 55], [65, 75], 25),
  // Oie : ~28 à 35 jours selon la race (30 en moyenne).
  profile('Oie', 30, [37.3, 37.5], [55, 60], [65, 75], 27),
];

// Ajoute au compte les profils par défaut qu'il n'a pas déjà (même nom).
// db : transaction dans le contexte du compte (RLS).
export async function addDefaultProfiles(db, userId) {
  const existing = await db.query('SELECT lower(payload->>\'name\') AS name FROM species_profiles WHERE owner_user_id = $1', [userId]);
  const taken = new Set(existing.rows.map((row) => row.name));
  for (const payload of DEFAULT_PROFILES) {
    if (taken.has(payload.name.toLowerCase())) continue;
    await db.query('INSERT INTO species_profiles (id, owner_user_id, payload) VALUES ($1, $2, $3)',
      [randomUUID(), userId, payload]);
  }
}

// Migration : les mêmes profils pour chaque compte existant. La politique RLS
// (FORCE) s'applique aussi au propriétaire des tables : le compte courant est
// donc défini pour chaque insertion.
export const DEFAULT_PROFILES_MIGRATION = `
DO $migration$
DECLARE
  account RECORD;
BEGIN
  FOR account IN SELECT id FROM app_users LOOP
    PERFORM set_config('app.user_id', account.id::text, true);
    INSERT INTO species_profiles (id, owner_user_id, payload)
    SELECT gen_random_uuid(), account.id, defaults.payload
      FROM jsonb_array_elements($profiles$${JSON.stringify(DEFAULT_PROFILES)}$profiles$::jsonb) AS defaults(payload)
     WHERE NOT EXISTS (
       SELECT 1 FROM species_profiles existing
        WHERE existing.owner_user_id = account.id
          AND lower(existing.payload->>'name') = lower(defaults.payload->>'name'));
  END LOOP;
  PERFORM set_config('app.user_id', '', true);
END $migration$;
`;

// Migration : intervalle de retournement ajouté aux profils qui n'en ont pas
// (auparavant la couveuse gardait son réglage, 3 h par défaut).
export const PROFILE_TURN_INTERVAL_MIGRATION = `
DO $migration$
DECLARE
  account RECORD;
BEGIN
  FOR account IN SELECT id FROM app_users LOOP
    PERFORM set_config('app.user_id', account.id::text, true);
    UPDATE species_profiles
       SET payload = payload || jsonb_build_object('turn_interval_h', ${DEFAULT_TURN_INTERVAL_H})
     WHERE owner_user_id = account.id AND NOT (payload ? 'turn_interval_h');
  END LOOP;
  PERFORM set_config('app.user_id', '', true);
END $migration$;
`;
