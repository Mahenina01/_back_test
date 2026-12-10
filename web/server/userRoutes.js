// Routes de l'application web. Elles s'exécutent TOUJOURS dans withTenant() :
// la RLS PostgreSQL limite chaque requête aux données du compte connecté, en
// plus des vérifications explicites ci-dessous (défense en profondeur).
import { randomUUID } from 'node:crypto';
import { DEFAULT_TURN_INTERVAL_H } from './defaultProfiles.js';
import { generateDeviceKey, hashDeviceKey } from './gateway.js';
import { commandMessage } from '../src/lib/activity.js';
import {
  ApiError,
  isOnline,
  isUuid,
  isValidModuleName,
  normalizeHardwareId,
  normalizeIncubatorId,
  requireUuid,
  SYSTEM_ACTUATORS,
  profileCommandAction,
  validateCommand,
} from './validation.js';

let telemetryCleanupCount = 0;

async function logEvent(db, incubatorId, type, message, actor) {
  await db.query(
    'INSERT INTO incubator_events (id, incubator_id, type, message, actor) VALUES ($1, $2, $3, $4, $5)',
    [randomUUID(), incubatorId, type, message, actor],
  );
}

// Toujours vérifié côté serveur : l'identifiant envoyé par le navigateur
// n'est jamais une preuve d'appartenance.
async function incubatorForUser(db, user, incubatorId) {
  const result = await db.query(
    'SELECT id, owner_user_id, name, status FROM incubators WHERE id = $1 AND owner_user_id = $2',
    [incubatorId, user.id],
  );
  if (!result.rows[0]) throw new ApiError(404, 'Couveuse introuvable.');
  return result.rows[0];
}

async function deviceForIncubator(db, incubatorId) {
  const result = await db.query(
    `SELECT d.id, d.hardware_id, d.role, d.link_online, d.last_seen_at, d.fw_version,
            g.hardware_id AS gateway_hardware_id, g.last_seen_at AS gateway_last_seen_at
       FROM devices d
       LEFT JOIN devices g ON g.id = d.gateway_id
      WHERE d.incubator_id = $1`,
    [incubatorId],
  );
  return result.rows[0] ?? null;
}

// État de la chaîne de communication vers une couveuse (scénarios D et E).
function linkState(device) {
  if (!device) return 'no_device';
  const gatewaySeen = device.role === 'master' ? device.last_seen_at : device.gateway_last_seen_at;
  if (!isOnline(gatewaySeen)) return 'gateway_offline';
  if (device.role === 'slave' && (!device.link_online || !isOnline(device.last_seen_at))) return 'module_offline';
  return 'online';
}

function profileFromBody(body) {
  const name = String(body.name ?? body.nom ?? '').trim();
  const duration = Number(body.duration_days ?? body.duree_jours);
  const tempMin = Number(body.temp_min ?? body.temperature_min);
  const tempMax = Number(body.temp_max ?? body.temperature_max);
  const humidityPhase1Min = Number(body.humidity_phase1_min);
  const humidityPhase1Max = Number(body.humidity_phase1_max);
  const humidityPhase2Min = Number(body.humidity_phase2_min);
  const humidityPhase2Max = Number(body.humidity_phase2_max);
  const turningStopDay = Number(body.turning_stop_day ?? body.jour_arret_retournement);
  const turningDays = body.turning_days ?? body.jours_retournement ?? [];
  const turnInterval = Number(body.turn_interval_h ?? body.intervalle_retournement_h ?? DEFAULT_TURN_INTERVAL_H);
  const numbers = [duration, tempMin, tempMax, humidityPhase1Min, humidityPhase1Max,
    humidityPhase2Min, humidityPhase2Max, turningStopDay];

  if (!name || name.length > 80 || numbers.some((value) => !Number.isFinite(value))) {
    throw new ApiError(400, 'Profil incomplet ou invalide.');
  }
  if (duration < 1 || duration > 60 || tempMin < 20 || tempMax > 45 || tempMin > tempMax) {
    throw new ApiError(400, 'Durée ou plage de température invalide.');
  }
  if ([humidityPhase1Min, humidityPhase1Max, humidityPhase2Min, humidityPhase2Max]
    .some((value) => value < 0 || value > 100)
    || humidityPhase1Min > humidityPhase1Max
    || humidityPhase2Min > humidityPhase2Max
    || turningStopDay < 1
    || turningStopDay > duration
    || !Array.isArray(turningDays)
    || turningDays.some((day) => !Number.isInteger(Number(day)) || Number(day) < 1 || Number(day) > turningStopDay)) {
    throw new ApiError(400, 'Humidité ou jours de retournement invalides.');
  }
  if (!Number.isInteger(turnInterval) || turnInterval < 1 || turnInterval > 24) {
    throw new ApiError(400, 'Intervalle de retournement invalide (1 à 24 heures).');
  }
  return {
    name,
    duration_days: duration,
    temp_min: tempMin,
    temp_max: tempMax,
    humidity_phase1_min: humidityPhase1Min,
    humidity_phase1_max: humidityPhase1Max,
    humidity_phase2_min: humidityPhase2Min,
    humidity_phase2_max: humidityPhase2Max,
    turning_stop_day: turningStopDay,
    turning_days: [...new Set(turningDays.map(Number))].sort((a, b) => a - b),
    turn_interval_h: turnInterval,
  };
}

// La commande est liée au module associé À SA CRÉATION : si le module est
// réassigné ensuite, elle expire au lieu d'atteindre une autre couveuse.
async function createCommand(db, incubatorId, actuator, action, actor, { requireDevice = true } = {}) {
  // Redémarrage / formatage : jeton unique fixé ici, jamais par le client.
  if (SYSTEM_ACTUATORS.includes(actuator)) action = String(Math.floor(Date.now() / 1000));
  validateCommand(actuator, action);
  const device = await deviceForIncubator(db, incubatorId);
  if (!device) {
    if (requireDevice) throw new ApiError(409, 'Aucun module ESP n’est associé à cette couveuse.');
    return null;
  }
  const result = await db.query(
    // clock_timestamp() : ordre strict même pour plusieurs commandes d'une transaction.
    `INSERT INTO device_commands (id, incubator_id, actuator, action, target_device_id, created_at)
     VALUES ($1, $2, $3, $4, $5, clock_timestamp())
     RETURNING id, actuator, action, status, created_at`,
    [randomUUID(), incubatorId, actuator, action, device.id],
  );
  await logEvent(db, incubatorId, 'commande', commandMessage(actuator, action), actor);
  return { ...result.rows[0], target_hardware_id: device.hardware_id };
}

// Date « AAAA-MM-JJ » d'une colonne DATE : le pilote pg la renvoie en objet
// Date (minuit local), une chaîne sinon. String(Date) donnerait « Wed Dec 09 ».
function isoDay(value) {
  if (value instanceof Date) {
    const pad = (number) => String(number).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
}

function currentDay(startDate) {
  const start = new Date(`${isoDay(startDate)}T00:00:00Z`);
  return Math.max(1, Math.floor((Date.now() - start.getTime()) / 86400000) + 1);
}

function addDays(date, days) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

async function currentCycle(db, incubatorId) {
  const result = await db.query(
    `SELECT c.id, c.start_date, c.end_date, p.payload AS profile
       FROM incubation_cycles c
       JOIN species_profiles p ON p.id = c.profile_id
      WHERE c.incubator_id = $1 AND c.status = 'active'
      ORDER BY c.created_at DESC LIMIT 1`,
    [incubatorId],
  );
  if (!result.rows[0]) return null;
  const row = result.rows[0];
  return {
    cycle: { id: row.id, start_date: row.start_date, end_date: row.end_date },
    species_profile: row.profile,
    current_day: currentDay(row.start_date),
    total_days: row.profile.duration_days,
  };
}

function deviceView(row) {
  return {
    id: row.id,
    hardware_id: row.hardware_id,
    role: row.role,
    name: row.name,
    gateway_id: row.gateway_id,
    incubator_id: row.incubator_id,
    incubator_name: row.incubator_name ?? null,
    fw_version: row.fw_version,
    last_seen_at: row.last_seen_at,
    // Synchronisation Cloud activée (clé créée) ; en attente du premier contact.
    has_key: Boolean(row.has_key),
    awaiting_first_contact: Boolean(row.has_key && !row.hardware_id),
    online: row.role === 'master'
      ? isOnline(row.last_seen_at)
      : Boolean(row.link_online && isOnline(row.last_seen_at) && isOnline(row.gateway_last_seen_at)),
  };
}

async function listDevices(db) {
  const result = await db.query(
    `SELECT d.*, i.name AS incubator_name, g.last_seen_at AS gateway_last_seen_at,
            EXISTS (SELECT 1 FROM device_credentials c WHERE c.device_id = d.id) AS has_key
       FROM devices d
       LEFT JOIN incubators i ON i.id = d.incubator_id
       LEFT JOIN devices g ON g.id = d.gateway_id
      ORDER BY d.role, d.created_at`,
  );
  return result.rows.map(deviceView);
}

async function deviceRoutes(ctx) {
  const { db, user, pathname, method, body } = ctx;
  if (pathname === '/devices' && method === 'GET') return [200, await listDevices(db)];

  if (pathname === '/devices' && method === 'POST') {
    // Activation de la synchronisation Cloud d'une couveuse MASTER, désignée
    // par son identifiant (CLOUD_INCUBATOR_ID) : aucune adresse MAC à saisir.
    // La clé n'est affichée qu'une seule fois ; l'adresse interne du module est
    // relevée à son premier contact.
    const name = body.name === undefined ? null : String(body.name).trim().slice(0, 80) || null;
    const deviceKey = generateDeviceKey();
    let id;
    let hardwareId = null;
    if (body.incubator_id !== undefined && body.incubator_id !== null) {
      const logicalId = normalizeIncubatorId(String(body.incubator_id).trim());
      if (!logicalId) throw new ApiError(400, 'CLOUD_INCUBATOR_ID invalide (format UUID).');
      // Identifiant relevé sur une couveuse configurée localement et encore
      // inconnue du Cloud : la couveuse est créée dans ce compte.
      // RLS : une couveuse visible appartient à ce compte ; sinon la clé
      // primaire révèle seulement qu'elle existe ailleurs (insertion ignorée).
      const known = await db.query('SELECT id FROM incubators WHERE id = $1', [logicalId]);
      if (!known.rows[0]) {
        const created = await db.query(
          `INSERT INTO incubators (id, owner_user_id, name) VALUES ($1, $2, $3)
           ON CONFLICT (id) DO NOTHING RETURNING id`,
          [logicalId, user.id, name && name.length >= 2 ? name : 'Couveuse MASTER']);
        if (!created.rows[0]) throw new ApiError(409, 'Cet identifiant de couveuse n’est pas disponible.');
        await logEvent(db, logicalId, 'incubateur', 'Couveuse créée depuis son identifiant local', user.email);
      }
      const incubator = await incubatorForUser(db, user, logicalId);
      const existing = await db.query(
        `SELECT d.id, d.hardware_id,
                EXISTS (SELECT 1 FROM device_credentials c WHERE c.device_id = d.id) AS has_key
           FROM devices d WHERE d.incubator_id = $1`,
        [incubator.id],
      );
      if (existing.rows[0]?.has_key) {
        throw new ApiError(409, 'La synchronisation de cette couveuse est déjà activée (régénérez sa clé si besoin).');
      }
      if (existing.rows[0]) {
        // Couveuse déjà connue (ex. SLAVE promue MASTER localement).
        id = existing.rows[0].id;
        hardwareId = existing.rows[0].hardware_id;
      } else {
        id = randomUUID();
        await db.query(
          `INSERT INTO devices (id, owner_user_id, hardware_id, role, name, incubator_id)
           VALUES ($1, $2, NULL, 'master', $3, $4)`,
          [id, user.id, name, incubator.id],
        );
      }
    } else if (body.hardware_id !== undefined) {
      // Ancien enregistrement par adresse MAC (outils existants).
      hardwareId = normalizeHardwareId(body.hardware_id);
      if (!hardwareId) throw new ApiError(400, 'Adresse MAC invalide (12 caractères hexadécimaux).');
      id = randomUUID();
      try {
        await db.query(
          `INSERT INTO devices (id, owner_user_id, hardware_id, role, name)
           VALUES ($1, $2, $3, 'master', $4)`,
          [id, user.id, hardwareId, name],
        );
      } catch (error) {
        if (error.code === '23505') throw new ApiError(409, 'Ce module est déjà enregistré.');
        throw error;
      }
    } else {
      throw new ApiError(400, 'Choisissez la couveuse MASTER à connecter au Cloud.');
    }
    await db.query(
      `INSERT INTO device_credentials (device_id, hardware_id, owner_user_id, key_hash)
       VALUES ($1, $2, $3, $4)`,
      [id, hardwareId, user.id, hashDeviceKey(deviceKey)],
    );
    const devices = await listDevices(db);
    return [201, { device: devices.find((device) => device.id === id), device_key: deviceKey }];
  }

  const match = pathname.match(/^\/devices\/([^/]+)(\/rotate-key)?$/);
  if (!match) return null;
  const deviceId = requireUuid(decodeURIComponent(match[1]), 'Module introuvable.');
  const existing = await db.query('SELECT id, role, hardware_id FROM devices WHERE id = $1', [deviceId]);
  const device = existing.rows[0];
  if (!device) throw new ApiError(404, 'Module introuvable.');

  if (match[2] && method === 'POST') {
    if (device.role !== 'master') throw new ApiError(400, 'Seul un MASTER possède une clé.');
    const deviceKey = generateDeviceKey();
    await db.query('UPDATE device_credentials SET key_hash = $1 WHERE device_id = $2',
      [hashDeviceKey(deviceKey), deviceId]);
    return [200, { device_key: deviceKey }];
  }
  if (!match[2] && method === 'PUT') {
    if (body.name !== undefined) {
      await db.query('UPDATE devices SET name = $1 WHERE id = $2',
        [String(body.name ?? '').trim().slice(0, 80) || null, deviceId]);
    }
    if (body.incubator_id !== undefined) {
      // L'association module <-> couveuse suit le CLOUD_INCUBATOR_ID annoncé
      // par le module ; l'organisation MASTER/SLAVE se fait en local.
      throw new ApiError(400,
        'Association automatique : elle suit l’identifiant CLOUD_INCUBATOR_ID de la couveuse (configuration locale).');
    }
    const devices = await listDevices(db);
    return [200, devices.find((item) => item.id === deviceId)];
  }
  if (!match[2] && method === 'DELETE') {
    await db.query('DELETE FROM devices WHERE id = $1', [deviceId]);
    return [204, null];
  }
  return null;
}

async function incubatorRoutes(ctx) {
  const { db, user, pathname, method, body, searchParams } = ctx;

  if (pathname === '/incubators' && method === 'GET') {
    // Vue d'ensemble du parc : liaison, dernière mesure réelle, alarmes actives
    // et incubation en cours. Rien n'est extrapolé : une couveuse sans mesure
    // renvoie latest = null.
    const result = await db.query(
      `SELECT i.id, i.name, d.hardware_id, d.role, d.link_online, d.last_seen_at, d.fw_version,
              g.last_seen_at AS gateway_last_seen_at, g.hardware_id AS gateway_hardware_id,
              r.payload AS latest_payload, r.recorded_at AS latest_recorded_at,
              (SELECT COUNT(*)::int FROM incubator_alarms a
                WHERE a.incubator_id = i.id AND a.status = 'active') AS active_alarms,
              c.start_date AS cycle_start, c.end_date AS cycle_end, p.payload->>'name' AS species
         FROM incubators i
         LEFT JOIN devices d ON d.incubator_id = i.id
         LEFT JOIN devices g ON g.id = d.gateway_id
         LEFT JOIN incubator_latest_readings r ON r.incubator_id = i.id
         LEFT JOIN LATERAL (
           SELECT start_date, end_date, profile_id FROM incubation_cycles
            WHERE incubator_id = i.id AND status = 'active' ORDER BY created_at DESC LIMIT 1
         ) c ON TRUE
         LEFT JOIN species_profiles p ON p.id = c.profile_id
        WHERE i.owner_user_id = $1
        ORDER BY i.created_at`,
      [user.id],
    );
    return [200, result.rows.map((row) => {
      const link = linkState(row.hardware_id ? row : null);
      const payload = row.latest_payload;
      const sensorFault = payload ? payload.sensor_fault !== false : null;
      return {
        id: row.id,
        name: row.name,
        status: link === 'online' ? 'online' : 'offline',
        link,
        hardware_id: row.hardware_id ?? null,
        device_role: row.role ?? null,
        gateway_hardware_id: row.role === 'slave' ? row.gateway_hardware_id ?? null : null,
        fw_version: row.fw_version ?? null,
        last_seen_at: row.last_seen_at ?? null,
        latest: payload ? {
          recorded_at: row.latest_recorded_at,
          temperature: sensorFault ? null : payload.temperature ?? null,
          humidity: sensorFault ? null : payload.humidity ?? null,
          target_temperature: payload.target_temperature ?? null,
          target_humidity: payload.target_humidity ?? null,
          sensor_fault: sensorFault,
          heater_on: payload.heater_on ?? null,
          motor_fault: payload.motor_fault ?? null,
        } : null,
        active_alarms: row.active_alarms,
        cycle: row.cycle_start ? {
          start_date: row.cycle_start,
          end_date: row.cycle_end,
          species: row.species ?? null,
          current_day: currentDay(row.cycle_start),
        } : null,
      };
    })];
  }

  // Alarmes et activité de tout le compte (cloche de notifications, tableau de bord).
  if (pathname === '/alarms' && method === 'GET') {
    const result = await db.query(
      `SELECT a.id, a.incubator_id, i.name AS incubator_name, a.code, a.message, a.severity,
              a.status, a.triggered_at, a.resolved_at
         FROM incubator_alarms a JOIN incubators i ON i.id = a.incubator_id
        WHERE i.owner_user_id = $1
        ORDER BY (a.status = 'active') DESC, a.triggered_at DESC LIMIT 100`,
      [user.id],
    );
    return [200, result.rows];
  }
  if (pathname === '/events' && method === 'GET') {
    const result = await db.query(
      `SELECT e.id, e.incubator_id, i.name AS incubator_name, e.type, e.message, e.actor AS "user",
              e.created_at AS timestamp
         FROM incubator_events e JOIN incubators i ON i.id = e.incubator_id
        WHERE i.owner_user_id = $1
        ORDER BY e.created_at DESC LIMIT 30`,
      [user.id],
    );
    return [200, result.rows];
  }

  if (pathname === '/incubators' && method === 'POST') {
    const name = String(body.name ?? '').trim();
    if (name.length < 2 || name.length > 80) throw new ApiError(400, 'Nom de couveuse invalide.');
    const id = randomUUID();
    const result = await db.query(
      'INSERT INTO incubators (id, owner_user_id, name) VALUES ($1, $2, $3) RETURNING id, name, status',
      [id, user.id, name],
    );
    await logEvent(db, id, 'incubateur', 'Couveuse créée', user.email);
    return [201, result.rows[0]];
  }

  const incubatorMatch = pathname.match(/^\/incubators\/([^/]+)(\/.*)?$/);
  if (!incubatorMatch) return null;
  const incubatorId = decodeURIComponent(incubatorMatch[1]);
  const sub = incubatorMatch[2] ?? '';
  const incubator = await incubatorForUser(db, user, incubatorId);

  if (sub === '') {
    if (method === 'GET') {
      const device = await deviceForIncubator(db, incubatorId);
      return [200, {
        id: incubator.id,
        name: incubator.name,
        status: incubator.status,
        device: device ? { hardware_id: device.hardware_id, role: device.role } : null,
      }];
    }
    if (method === 'PUT') {
      const name = String(body.name ?? body.nom ?? incubator.name).trim();
      if (name.length < 2 || name.length > 80) throw new ApiError(400, 'Nom de couveuse invalide.');
      const result = await db.query(
        'UPDATE incubators SET name = $1 WHERE id = $2 RETURNING id, name, status', [name, incubatorId]);
      // Le nouveau nom est aussi envoyé à la couveuse (écran, réseau local),
      // quand il respecte ses règles. Sinon il ne change qu'en ligne.
      let command = null;
      if (name !== incubator.name && isValidModuleName(name)) {
        command = await createCommand(db, incubatorId, 'set_name', name, user.email, { requireDevice: false });
      }
      return [200, { ...result.rows[0], command }];
    }
    if (method === 'DELETE') {
      // Son MASTER quitte le compte avec elle (clé comprise) : la couveuse est
      // libérée et pourra être ajoutée de nouveau par son numéro, par ce
      // compte ou un autre. Un SLAVE, lui, suit son MASTER.
      await db.query(
        "DELETE FROM devices WHERE incubator_id = $1 AND (hardware_id IS NULL OR role = 'master')",
        [incubatorId],
      );
      await db.query('DELETE FROM incubators WHERE id = $1', [incubatorId]);
      return [204, null];
    }
  }

  const cycleMatch = sub.match(/^\/cycle(?:\/(start|stop|cancel))?$/);
  if (cycleMatch) {
    const action = cycleMatch[1];
    if (!action && method === 'GET') {
      return [200, (await currentCycle(db, incubatorId))
        || { cycle: null, species_profile: null, current_day: 0, total_days: 0 }];
    }
    if (action === 'start' && method === 'POST') {
      if (!isUuid(body.species_profile_id)) throw new ApiError(404, 'Profil d’incubation introuvable.');
      const profileResult = await db.query(
        'SELECT id, payload FROM species_profiles WHERE id = $1 AND owner_user_id = $2',
        [body.species_profile_id, user.id],
      );
      const profile = profileResult.rows[0];
      if (!profile) throw new ApiError(404, 'Profil d’incubation introuvable.');
      const parsedStartDate = body.start_date ? new Date(body.start_date) : new Date();
      if (Number.isNaN(parsedStartDate.getTime())) throw new ApiError(400, 'Date de début invalide.');
      const startDate = parsedStartDate.toISOString().slice(0, 10);
      const endDate = addDays(startDate, Number(profile.payload.duration_days));
      const cycleId = randomUUID();
      await db.query(
        "UPDATE incubation_cycles SET status = 'stopped' WHERE incubator_id = $1 AND status = 'active'",
        [incubatorId],
      );
      await db.query(
        `INSERT INTO incubation_cycles (id, incubator_id, profile_id, start_date, end_date)
         VALUES ($1, $2, $3, $4, $5)`,
        [cycleId, incubatorId, profile.id, startDate, endDate],
      );
      await logEvent(db, incubatorId, 'cycle', `Cycle démarré : ${profile.payload.name}`, user.email);
      // La couveuse compte ses jours elle-même (écran, phases) : début transmis.
      // Démarré aujourd'hui : maintenant ; sinon minuit (UTC) du jour choisi.
      const startEpoch = startDate === new Date().toISOString().slice(0, 10)
        ? Math.floor(Date.now() / 1000) : Math.floor(new Date(`${startDate}T00:00:00Z`).getTime() / 1000);
      // Profil complet d'abord (phases, retournement, durée), puis le début.
      const profileAction = profileCommandAction(profile.payload);
      if (profileAction) {
        await createCommand(db, incubatorId, 'profile', profileAction, user.email, { requireDevice: false });
        const moduleName = String(profile.payload.name ?? '').trim().slice(0, 24).trim();
        if (isValidModuleName(moduleName)) {
          await createCommand(db, incubatorId, 'profile_name', moduleName, user.email, { requireDevice: false });
        }
      }
      const queued = await createCommand(db, incubatorId, 'cycle', String(startEpoch), user.email, { requireDevice: false });
      // Retournement du profil appliqué à la couveuse (et non son réglage précédent).
      const frequency = Number.isInteger(profile.payload.turn_interval_h) ? profile.payload.turn_interval_h : DEFAULT_TURN_INTERVAL_H;
      await db.query(
        `INSERT INTO incubator_settings (incubator_id, settings) VALUES ($1, $2)
         ON CONFLICT (incubator_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = NOW()`,
        [incubatorId, { enabled: true, frequency_hours: frequency }],
      );
      if (queued) {
        await createCommand(db, incubatorId, 'turn_interval', String(frequency), user.email);
        await createCommand(db, incubatorId, 'turn_auto', 'on', user.email);
      }
      return [201, {
        cycle: { id: cycleId, start_date: startDate, end_date: endDate },
        species_profile: profile.payload,
        current_day: currentDay(startDate),
        total_days: profile.payload.duration_days,
      }];
    }
    if ((action === 'stop' || action === 'cancel') && method === 'POST') {
      const status = action === 'stop' ? 'stopped' : 'cancelled';
      const updated = await db.query(
        `UPDATE incubation_cycles SET status = $1
          WHERE incubator_id = $2 AND status = 'active' RETURNING id`,
        [status, incubatorId],
      );
      if (!updated.rowCount) throw new ApiError(404, 'Aucun cycle actif.');
      await logEvent(db, incubatorId, 'cycle', `Cycle ${action === 'stop' ? 'arrêté' : 'annulé'}`, user.email);
      await createCommand(db, incubatorId, 'cycle', 'stop', user.email, { requireDevice: false });
      return [200, { status }];
    }
  }

  const telemetryMatch = sub.match(/^\/telemetry\/(live|history|history\/export|trend|tilt|hatch)$/);
  if (telemetryMatch) {
    const action = telemetryMatch[1];
    if (action === 'live' && method === 'GET') {
      const result = await db.query(
        'SELECT payload, recorded_at FROM incubator_latest_readings WHERE incubator_id = $1',
        [incubatorId],
      );
      const latest = result.rows[0];
      const timestamp = latest?.recorded_at ?? null;
      const online = isOnline(timestamp);
      const device = await deviceForIncubator(db, incubatorId);
      const nextTurnSeconds = latest?.payload?.next_turn_s;
      return [200, {
        status: online ? 'online' : 'offline',
        link: linkState(device),
        device: device ? {
          hardware_id: device.hardware_id,
          role: device.role,
          gateway_hardware_id: device.gateway_hardware_id,
          last_seen_at: device.last_seen_at,
          fw_version: device.fw_version,
        } : null,
        latest_reading: latest ? { ...latest.payload, timestamp } : null,
        next_turning_at: online && Number.isFinite(nextTurnSeconds)
          ? new Date(new Date(timestamp).getTime() + nextTurnSeconds * 1000).toISOString()
          : null,
      }];
    }
    // Tendance des 12 dernières heures pour les petites courbes du tableau de
    // bord : moyennes par tranche de 15 min (48 points au plus), mesures
    // valides uniquement (sonde sans défaut).
    if (action === 'trend' && method === 'GET') {
      const result = await db.query(
        `SELECT to_timestamp(floor(extract(epoch FROM recorded_at) / 900) * 900) AS bucket,
                avg(CASE WHEN jsonb_typeof(payload->'temperature') = 'number'
                         THEN (payload->>'temperature')::float END) AS temperature,
                avg(CASE WHEN jsonb_typeof(payload->'humidity') = 'number'
                         THEN (payload->>'humidity')::float
                         WHEN jsonb_typeof(payload->'humidite') = 'number'
                         THEN (payload->>'humidite')::float END) AS humidity
           FROM telemetry_readings
          WHERE incubator_id = $1 AND recorded_at >= NOW() - INTERVAL '12 hours'
            AND payload->>'sensor_fault' = 'false'
          GROUP BY bucket
          ORDER BY bucket`,
        [incubatorId],
      );
      const round = (value) => (value === null || value === undefined ? null : Math.round(Number(value) * 10) / 10);
      return [200, result.rows.map((row) => ({
        timestamp: row.bucket,
        temperature: round(row.temperature),
        humidity: round(row.humidity),
      }))];
    }
    if ((action === 'history' || action === 'history/export') && method === 'GET') {
      const period = searchParams.get('period') || '24h';
      let result;
      if (period === '24h' || period === '7d' || period === '30d') {
        const interval = period === '24h' ? '1 day' : period === '7d' ? '7 days' : '30 days';
        result = await db.query(
          `SELECT payload, recorded_at FROM telemetry_readings
            WHERE incubator_id = $1 AND recorded_at >= NOW() - $2::interval
            ORDER BY recorded_at`,
          [incubatorId, interval],
        );
      } else {
        const dates = period.split('_');
        if (dates.length !== 2 || dates.some((date) => !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
          throw new ApiError(400, 'Période d’historique invalide.');
        }
        result = await db.query(
          `SELECT payload, recorded_at FROM telemetry_readings
            WHERE incubator_id = $1 AND recorded_at >= $2::date
              AND recorded_at < ($3::date + INTERVAL '1 day')
            ORDER BY recorded_at`,
          [incubatorId, dates[0], dates[1]],
        );
      }
      telemetryCleanupCount += 1;
      if (telemetryCleanupCount >= 200) {
        telemetryCleanupCount = 0;
        await db.query("DELETE FROM telemetry_readings WHERE recorded_at < NOW() - INTERVAL '180 days'");
      }
      return [200, result.rows.map((row) => ({ ...row.payload, timestamp: row.recorded_at }))];
    }
    if (action === 'tilt' && method === 'POST') {
      return [202, await createCommand(db, incubatorId, 'turning_motor', 'trigger', user.email)];
    }
    if (action === 'hatch' && method === 'POST') {
      throw new ApiError(501, 'Cette commande n’est pas prise en charge par le firmware actuel.');
    }
  }

  const alarmMatch = sub.match(/^\/alarms(?:\/(summary)|\/([^/]+)\/resolve)?$/);
  if (alarmMatch) {
    if (alarmMatch[1] && method === 'GET') {
      const result = await db.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active,
                COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved
           FROM incubator_alarms WHERE incubator_id = $1`,
        [incubatorId],
      );
      return [200, result.rows[0]];
    }
    if (alarmMatch[2] && method === 'POST') {
      const result = await db.query(
        `UPDATE incubator_alarms SET status = 'resolved', resolved_at = NOW()
          WHERE id = $1 AND incubator_id = $2 AND status = 'active' RETURNING id`,
        [requireUuid(decodeURIComponent(alarmMatch[2]), 'Alarme active introuvable.'), incubatorId],
      );
      if (!result.rowCount) throw new ApiError(404, 'Alarme active introuvable.');
      return [200, { status: 'resolved' }];
    }
    if (!alarmMatch[1] && !alarmMatch[2] && method === 'GET') {
      const result = await db.query(
        `SELECT id, code, message, severity, status, triggered_at
           FROM incubator_alarms WHERE incubator_id = $1
          ORDER BY triggered_at DESC LIMIT 200`,
        [incubatorId],
      );
      return [200, result.rows];
    }
  }

  const commandMatch = sub.match(/^\/commands(?:\/([^/]+))?$/);
  if (commandMatch) {
    if (!commandMatch[1] && method === 'POST') {
      return [202, await createCommand(db, incubatorId, String(body.actuator), String(body.action), user.email)];
    }
    if (!commandMatch[1] && method === 'GET') {
      const result = await db.query(
        `SELECT id, actuator, action, status, status_detail, created_at, updated_at
           FROM device_commands WHERE incubator_id = $1
          ORDER BY created_at DESC LIMIT 50`,
        [incubatorId],
      );
      return [200, result.rows];
    }
    if (commandMatch[1] && method === 'GET') {
      const commandId = requireUuid(decodeURIComponent(commandMatch[1]), 'Commande introuvable.');
      const result = await db.query(
        `SELECT id, actuator, action, status, status_detail, created_at, delivered_at,
                updated_at, acknowledged_at
           FROM device_commands WHERE id = $1 AND incubator_id = $2`,
        [commandId, incubatorId],
      );
      if (!result.rows[0]) throw new ApiError(404, 'Commande introuvable.');
      return [200, result.rows[0]];
    }
  }

  const scheduleMatch = sub.match(/^\/turning-schedules(?:\/([^/]+))?$/);
  if (scheduleMatch) {
    const scheduleId = scheduleMatch[1]
      ? requireUuid(decodeURIComponent(scheduleMatch[1]), 'Retournement planifié introuvable.')
      : null;
    if (!scheduleId && method === 'GET') {
      const result = await db.query(
        `SELECT id, scheduled_at, status FROM turning_schedules
          WHERE incubator_id = $1 AND status IN ('pending', 'queued') ORDER BY scheduled_at`,
        [incubatorId],
      );
      return [200, result.rows];
    }
    if (!scheduleId && method === 'POST') {
      const scheduledAt = new Date(body.scheduled_at);
      if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
        throw new ApiError(400, 'La date de retournement doit être dans le futur.');
      }
      const result = await db.query(
        `INSERT INTO turning_schedules (id, incubator_id, scheduled_at)
         VALUES ($1, $2, $3) RETURNING id, scheduled_at, status`,
        [randomUUID(), incubatorId, scheduledAt.toISOString()],
      );
      return [201, result.rows[0]];
    }
    if (scheduleId && method === 'DELETE') {
      const result = await db.query(
        `DELETE FROM turning_schedules WHERE id = $1 AND incubator_id = $2 AND status = 'pending' RETURNING id`,
        [scheduleId, incubatorId],
      );
      if (!result.rowCount) throw new ApiError(404, 'Retournement planifié introuvable.');
      return [204, null];
    }
  }

  const settingsMatch = sub.match(/^\/settings\/(auto-turn|sync-ntp|events|firmware-config)$/);
  if (settingsMatch) {
    const action = settingsMatch[1];
    if ((action === 'auto-turn' || action === 'firmware-config') && method === 'GET') {
      const result = await db.query('SELECT settings FROM incubator_settings WHERE incubator_id = $1', [incubatorId]);
      return [200, result.rows[0]?.settings ?? { enabled: true, frequency_hours: 3 }];
    }
    if (action === 'auto-turn' && method === 'PUT') {
      const frequency = Number(body.frequency_hours);
      if (!Number.isInteger(frequency) || frequency < 1 || frequency > 24 || typeof body.enabled !== 'boolean') {
        throw new ApiError(400, 'Fréquence de retournement invalide.');
      }
      const settings = { enabled: body.enabled, frequency_hours: frequency };
      await db.query(
        `INSERT INTO incubator_settings (incubator_id, settings) VALUES ($1, $2)
         ON CONFLICT (incubator_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = NOW()`,
        [incubatorId, settings],
      );
      // Sans module associé, le réglage est enregistré mais rien n'est envoyé.
      const first = await createCommand(db, incubatorId, 'turn_interval', String(frequency), user.email,
        { requireDevice: false });
      if (first) {
        await createCommand(db, incubatorId, 'turn_auto', body.enabled ? 'on' : 'off', user.email);
      }
      await logEvent(db, incubatorId, 'consigne', `Retournement automatique : ${frequency} h`, user.email);
      return [200, { ...settings, queued: Boolean(first) }];
    }
    if (action === 'events' && method === 'GET') {
      const result = await db.query(
        `SELECT id, type, message, actor AS "user", created_at AS timestamp
           FROM incubator_events WHERE incubator_id = $1 ORDER BY created_at DESC LIMIT 200`,
        [incubatorId],
      );
      return [200, result.rows];
    }
    if (action === 'sync-ntp' && method === 'POST') {
      return [202, await createCommand(db, incubatorId, 'set_time',
        String(Math.floor(Date.now() / 1000)), user.email)];
    }
  }
  return null;
}

async function profileRoutes(ctx) {
  const { db, user, pathname, method, body } = ctx;
  const match = pathname.match(/^\/species-profiles(?:\/([^/]+))?$/);
  if (!match) return null;
  const profileId = match[1] ? requireUuid(decodeURIComponent(match[1]), 'Profil introuvable.') : null;
  if (!profileId && method === 'GET') {
    const result = await db.query(
      'SELECT id, payload FROM species_profiles WHERE owner_user_id = $1 ORDER BY created_at', [user.id]);
    return [200, result.rows.map((row) => ({ id: row.id, ...row.payload }))];
  }
  if (!profileId && method === 'POST') {
    const profile = profileFromBody(body);
    const result = await db.query(
      'INSERT INTO species_profiles (id, owner_user_id, payload) VALUES ($1, $2, $3) RETURNING id',
      [randomUUID(), user.id, profile],
    );
    return [201, { id: result.rows[0].id, ...profile }];
  }
  if (profileId && method === 'PUT') {
    const profile = profileFromBody(body);
    const result = await db.query(
      `UPDATE species_profiles SET payload = $1, updated_at = NOW()
        WHERE id = $2 AND owner_user_id = $3 RETURNING id`,
      [profile, profileId, user.id],
    );
    if (!result.rowCount) throw new ApiError(404, 'Profil introuvable.');
    return [200, { id: profileId, ...profile }];
  }
  if (profileId && method === 'DELETE') {
    const result = await db.query(
      'DELETE FROM species_profiles WHERE id = $1 AND owner_user_id = $2 RETURNING id', [profileId, user.id]);
    if (!result.rowCount) throw new ApiError(404, 'Profil introuvable.');
    return [204, null];
  }
  return null;
}

export async function handleUserRoute(ctx) {
  for (const routes of [deviceRoutes, incubatorRoutes, profileRoutes]) {
    const response = await routes(ctx);
    if (response) return response;
  }
  throw new ApiError(404, 'Route API introuvable.');
}
