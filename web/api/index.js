import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { ensureDatabase, query, transaction } from '../server/db.js';
import {
  createAccessToken,
  hashPassword,
  readAccessToken,
  verifyPassword,
} from '../server/security.js';

class ApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

let rateLimitCleanupCount = 0;
let telemetryCleanupCount = 0;

function send(res, statusCode, payload) {
  res.statusCode = statusCode;
  if (statusCode === 204) {
    res.end();
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function requestPath(req) {
  const url = new URL(req.url || '/', 'https://vercel.invalid');
  const rewrittenPath = url.searchParams.get('path');
  const pathname = rewrittenPath
    ? `/${rewrittenPath.replace(/^\/+|\/+$/g, '')}`
    : url.pathname.replace(/^\/api(?=\/|$)/, '') || '/';
  return { pathname, searchParams: url.searchParams };
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      throw new ApiError(400, 'Corps JSON invalide.');
    }
  }
  return {};
}

function safeUser(row) {
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}

async function authenticatedUser(req) {
  const claims = readAccessToken(req.headers.authorization);
  if (!claims) throw new ApiError(401, 'Session invalide ou expirée.');

  const result = await query(
    'SELECT id, name, email, role FROM app_users WHERE id = $1',
    [claims.sub],
  );
  if (!result.rows[0]) throw new ApiError(401, 'Compte introuvable.');
  return safeUser(result.rows[0]);
}

async function incubatorForUser(user, incubatorId) {
  const result = await query(
    `SELECT id, owner_user_id, name, status
       FROM incubators
      WHERE id = $1 AND ($2 = 'admin' OR owner_user_id = $3)`,
    [incubatorId, user.role, user.id],
  );
  if (!result.rows[0]) throw new ApiError(404, 'Couveuse introuvable.');
  return result.rows[0];
}

function validEmail(value) {
  return typeof value === 'string'
    && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function enforceAuthRateLimit(req, action, limit) {
  const forwardedFor = req.headers['x-forwarded-for'];
  const ip = String(req.headers['x-real-ip'] || forwardedFor || 'unknown')
    .split(',')[0]
    .trim();
  const key = createHash('sha256').update(`${action}:${ip}`).digest('hex');
  const result = await query(
    `INSERT INTO auth_rate_limits (bucket_key, window_started_at, attempt_count)
     VALUES ($1, NOW(), 1)
     ON CONFLICT (bucket_key) DO UPDATE
       SET window_started_at = CASE
             WHEN auth_rate_limits.window_started_at < NOW() - INTERVAL '15 minutes'
             THEN NOW() ELSE auth_rate_limits.window_started_at
           END,
           attempt_count = CASE
             WHEN auth_rate_limits.window_started_at < NOW() - INTERVAL '15 minutes'
             THEN 1 ELSE auth_rate_limits.attempt_count + 1
           END
     RETURNING attempt_count`,
    [key],
  );
  if (result.rows[0].attempt_count > limit) {
    throw new ApiError(429, 'Trop de tentatives. Réessayez dans 15 minutes.');
  }
  rateLimitCleanupCount += 1;
  if (rateLimitCleanupCount >= 100) {
    rateLimitCleanupCount = 0;
    await query("DELETE FROM auth_rate_limits WHERE window_started_at < NOW() - INTERVAL '1 day'");
  }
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
  const numbers = [
    duration, tempMin, tempMax, humidityPhase1Min, humidityPhase1Max,
    humidityPhase2Min, humidityPhase2Max, turningStopDay,
  ];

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
  };
}

function checkDeviceKey(req) {
  const expectedValue = process.env.DEVICE_API_KEY;
  const receivedValue = req.headers['x-device-key'];
  if (!expectedValue) throw new ApiError(503, 'DEVICE_API_KEY n’est pas configurée.');
  if (typeof receivedValue !== 'string') throw new ApiError(401, 'Clé appareil invalide.');

  const expected = Buffer.from(expectedValue);
  const received = Buffer.from(receivedValue);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    throw new ApiError(401, 'Clé appareil invalide.');
  }
}

async function logEvent(incubatorId, type, message, actor, client) {
  const execute = client ? client.query.bind(client) : query;
  await execute(
    'INSERT INTO incubator_events (id, incubator_id, type, message, actor) VALUES ($1, $2, $3, $4, $5)',
    [randomUUID(), incubatorId, type, message, actor],
  );
}

async function updateAlarms(incubatorId, reading, client) {
  const execute = client.query.bind(client);
  const conditions = [
    ['sensor_fault', Boolean(reading.sensor_fault), 'Défaut de sonde détecté', 'critique'],
    ['water_empty', Boolean(reading.water_level_empty), 'Réservoir d’eau vide', 'élevée'],
    ['water_low', Boolean(reading.water_level_low) && !reading.water_level_empty, 'Niveau d’eau bas', 'moyenne'],
    ['motor_fault', Boolean(reading.motor_fault), 'Défaut du moteur de retournement', 'élevée'],
  ];

  for (const [code, active, message, severity] of conditions) {
    if (active) {
      await execute(
        `INSERT INTO incubator_alarms (id, incubator_id, code, message, severity)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (incubator_id, code) WHERE status = 'active' DO NOTHING`,
        [randomUUID(), incubatorId, code, message, severity],
      );
    } else {
      await execute(
        `UPDATE incubator_alarms
            SET status = 'resolved', resolved_at = NOW()
          WHERE incubator_id = $1 AND code = $2 AND status = 'active'`,
        [incubatorId, code],
      );
    }
  }
}

function validateCommand(actuator, action) {
  const allowed = {
    pump: ['on', 'off'],
    turning_motor: ['trigger'],
    mixing_fan: ['on', 'off'],
    debug_led: ['on', 'off'],
    turn_interval: Array.from({ length: 24 }, (_, index) => String(index + 1)),
    turn_auto: ['on', 'off'],
    set_time: null,
  };
  if (actuator === 'set_time') {
    const epoch = Number(action);
    if (!/^\d{10}$/.test(action) || epoch < 1577836800 || epoch > 4102444800) {
      throw new ApiError(400, 'Horodatage de synchronisation invalide.');
    }
    return;
  }
  if (!allowed[actuator]?.includes(action)) {
    throw new ApiError(400, 'Commande non prise en charge par le firmware.');
  }
}

async function insertCommand(client, incubatorId, actuator, action) {
  validateCommand(actuator, action);
  return client.query(
    `INSERT INTO device_commands (id, incubator_id, actuator, action)
     VALUES ($1, $2, $3, $4)
     RETURNING id, actuator, action, status, created_at`,
    [randomUUID(), incubatorId, actuator, action],
  );
}

async function createCommand(incubatorId, actuator, action, actor) {
  return transaction(async (client) => {
    const result = await insertCommand(client, incubatorId, actuator, action);
    await logEvent(incubatorId, 'commande', `${actuator} : ${action}`, actor, client);
    return result.rows[0];
  });
}

function currentDay(startDate) {
  const start = new Date(`${String(startDate).slice(0, 10)}T00:00:00Z`);
  return Math.max(1, Math.floor((Date.now() - start.getTime()) / 86400000) + 1);
}

function addDays(date, days) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

async function currentCycle(incubatorId) {
  const result = await query(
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

async function devicePendingCommands(incubatorId) {
  return transaction(async (client) => {
    const dueSchedules = await client.query(
      `SELECT id FROM turning_schedules
        WHERE incubator_id = $1 AND status = 'pending' AND scheduled_at <= NOW()
        FOR UPDATE SKIP LOCKED`,
      [incubatorId],
    );
    for (const schedule of dueSchedules.rows) {
      await client.query(
        'INSERT INTO device_commands (id, incubator_id, actuator, action) VALUES ($1, $2, $3, $4)',
        [randomUUID(), incubatorId, 'turning_motor', 'trigger'],
      );
      await client.query(
        "UPDATE turning_schedules SET status = 'queued' WHERE id = $1",
        [schedule.id],
      );
    }

    const commands = await client.query(
      `WITH next_commands AS (
         SELECT id FROM device_commands
          WHERE incubator_id = $1 AND status = 'pending'
          ORDER BY created_at
          LIMIT 20
          FOR UPDATE SKIP LOCKED
       )
       UPDATE device_commands AS command
          SET status = 'delivered'
         FROM next_commands
        WHERE command.id = next_commands.id
       RETURNING command.id, command.actuator, command.action`,
      [incubatorId],
    );
    return commands.rows;
  });
}

export default async function handler(req, res) {
  const allowedOrigin = process.env.APP_ORIGIN?.replace(/\/$/, '');
  const requestOrigin = req.headers.origin;
  const developmentOrigin = ['http://localhost:5173', 'http://127.0.0.1:5173'];
  const allowedOrigins = [allowedOrigin, ...developmentOrigin].filter(Boolean);

  if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Device-Key');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    send(res, 204);
    return;
  }

  const { pathname, searchParams } = requestPath(req);
  try {
    if (pathname === '/health' && req.method === 'GET') {
      await ensureDatabase();
      await query('SELECT 1');
      send(res, 200, { status: 'ok' });
      return;
    }

    if (pathname === '/auth/register' && req.method === 'POST') {
      await enforceAuthRateLimit(req, 'register', 5);
      const body = await readBody(req);
      const name = String(body.full_name ?? body.name ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = body.password;
      if (name.length < 2 || name.length > 100 || !validEmail(email)
        || typeof password !== 'string' || password.length < 8 || password.length > 200) {
        throw new ApiError(400, 'Nom, adresse e-mail ou mot de passe invalide (8 caractères minimum).');
      }

      const result = await query(
        `INSERT INTO app_users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'user')
         RETURNING id, name, email, role`,
        [randomUUID(), name, email, await hashPassword(password)],
      );
      send(res, 201, { user: safeUser(result.rows[0]) });
      return;
    }

    if (pathname === '/auth/login' && req.method === 'POST') {
      await enforceAuthRateLimit(req, 'login', 10);
      const body = await readBody(req);
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = body.password;
      if (!validEmail(email) || typeof password !== 'string') {
        throw new ApiError(400, 'Adresse e-mail ou mot de passe invalide.');
      }
      const result = await query(
        'SELECT id, name, email, role, password_hash FROM app_users WHERE email = $1',
        [email],
      );
      const account = result.rows[0];
      if (!account || !(await verifyPassword(password, account.password_hash))) {
        throw new ApiError(401, 'Adresse e-mail ou mot de passe incorrect.');
      }
      const user = safeUser(account);
      send(res, 200, { user, access_token: createAccessToken(user) });
      return;
    }

    if (pathname === '/auth/logout' && req.method === 'POST') {
      send(res, 204);
      return;
    }

    if (pathname === '/auth/me' && req.method === 'GET') {
      send(res, 200, { user: await authenticatedUser(req) });
      return;
    }

    const deviceReadings = pathname.match(/^\/incubators\/([^/]+)\/telemetry\/readings$/);
    if (deviceReadings && req.method === 'POST') {
      checkDeviceKey(req);
      const incubatorId = decodeURIComponent(deviceReadings[1]);
      const incubator = await query('SELECT id FROM incubators WHERE id = $1', [incubatorId]);
      if (!incubator.rowCount) throw new ApiError(404, 'Couveuse introuvable.');
      const body = await readBody(req);
      const temperature = Number(body.temperature);
      const humidity = Number(body.humidity);
      const heatingPwm = Number(body.heating_pwm);
      if (![temperature, humidity, heatingPwm].every(Number.isFinite)
        || temperature < -20 || temperature > 80 || humidity < 0 || humidity > 100
        || heatingPwm < 0 || heatingPwm > 100) {
        throw new ApiError(400, 'Mesure capteur invalide.');
      }
      const reading = {
        ...body,
        temperature,
        humidity,
        heating_pwm: heatingPwm,
        sensor_fault: Boolean(body.sensor_fault),
      };
      await transaction(async (client) => {
        await client.query(
          `INSERT INTO incubator_latest_readings (incubator_id, recorded_at, payload)
           VALUES ($1, NOW(), $2)
           ON CONFLICT (incubator_id) DO UPDATE
             SET recorded_at = EXCLUDED.recorded_at, payload = EXCLUDED.payload`,
          [incubatorId, reading],
        );
        await client.query(
          `INSERT INTO telemetry_readings (incubator_id, payload)
           SELECT $1, $2
            WHERE NOT EXISTS (
              SELECT 1 FROM telemetry_readings
               WHERE incubator_id = $1
                 AND recorded_at >= date_trunc('minute', NOW())
            )`,
          [incubatorId, reading],
        );
        await updateAlarms(incubatorId, reading, client);
        telemetryCleanupCount += 1;
        if (telemetryCleanupCount >= 1000) {
          telemetryCleanupCount = 0;
          await client.query(
            "DELETE FROM telemetry_readings WHERE recorded_at < NOW() - INTERVAL '90 days'",
          );
        }
      });
      send(res, 201, { accepted: true });
      return;
    }

    const pendingCommands = pathname.match(/^\/incubators\/([^/]+)\/commands\/pending$/);
    if (pendingCommands && req.method === 'GET') {
      checkDeviceKey(req);
      const commands = await devicePendingCommands(decodeURIComponent(pendingCommands[1]));
      send(res, 200, commands);
      return;
    }

    const commandAck = pathname.match(/^\/incubators\/([^/]+)\/commands\/([^/]+)\/ack$/);
    if (commandAck && req.method === 'POST') {
      checkDeviceKey(req);
      const body = await readBody(req);
      const status = body.status === 'acknowledged' ? 'acknowledged' : 'failed';
      const result = await query(
        `UPDATE device_commands
            SET status = $1, acknowledged_at = NOW()
          WHERE id = $2 AND incubator_id = $3 AND status = 'delivered'
          RETURNING id`,
        [status, decodeURIComponent(commandAck[2]), decodeURIComponent(commandAck[1])],
      );
      if (!result.rowCount) throw new ApiError(404, 'Commande introuvable ou déjà traitée.');
      send(res, 200, { status });
      return;
    }

    const user = await authenticatedUser(req);

    if (pathname === '/incubators' && req.method === 'GET') {
      const result = await query(
        `SELECT i.id, i.name, i.status,
                (SELECT r.recorded_at FROM incubator_latest_readings r
                  WHERE r.incubator_id = i.id) AS last_reading
           FROM incubators i
          WHERE ($1 = 'admin' OR i.owner_user_id = $2)
          ORDER BY i.created_at`,
        [user.role, user.id],
      );
      send(res, 200, result.rows.map((row) => ({
        id: row.id,
        name: row.name,
        status: row.last_reading && Date.now() - new Date(row.last_reading).getTime() < 20000
          ? 'online'
          : row.status,
      })));
      return;
    }

    if (pathname === '/incubators' && req.method === 'POST') {
      const body = await readBody(req);
      const name = String(body.name ?? '').trim();
      if (name.length < 2 || name.length > 80) throw new ApiError(400, 'Nom de couveuse invalide.');
      const incubator = await transaction(async (client) => {
        const id = randomUUID();
        const result = await client.query(
          `INSERT INTO incubators (id, owner_user_id, name)
           VALUES ($1, $2, $3) RETURNING id, name, status`,
          [id, user.id, name],
        );
        await logEvent(id, 'incubateur', 'Couveuse créée', user.email, client);
        return result.rows[0];
      });
      send(res, 201, incubator);
      return;
    }

    const incubatorMatch = pathname.match(/^\/incubators\/([^/]+)$/);
    if (incubatorMatch) {
      const incubatorId = decodeURIComponent(incubatorMatch[1]);
      const incubator = await incubatorForUser(user, incubatorId);
      if (req.method === 'GET') {
        send(res, 200, { id: incubator.id, name: incubator.name, status: incubator.status });
        return;
      }
      if (req.method === 'PUT') {
        const body = await readBody(req);
        const name = String(body.name ?? body.nom ?? incubator.name).trim();
        if (name.length < 2 || name.length > 80) throw new ApiError(400, 'Nom de couveuse invalide.');
        const result = await query(
          'UPDATE incubators SET name = $1 WHERE id = $2 RETURNING id, name, status',
          [name, incubatorId],
        );
        send(res, 200, result.rows[0]);
        return;
      }
      if (req.method === 'DELETE') {
        await query('DELETE FROM incubators WHERE id = $1', [incubatorId]);
        send(res, 204);
        return;
      }
    }

    const profileRoute = pathname.match(/^\/species-profiles(?:\/([^/]+))?$/);
    if (profileRoute) {
      const profileId = profileRoute[1] ? decodeURIComponent(profileRoute[1]) : null;
      if (req.method === 'GET' && !profileId) {
        const result = await query(
          `SELECT id, payload FROM species_profiles
            WHERE ($1 = 'admin' OR owner_user_id = $2)
            ORDER BY created_at`,
          [user.role, user.id],
        );
        send(res, 200, result.rows.map((row) => ({ id: row.id, ...row.payload })));
        return;
      }
      if (req.method === 'POST' && !profileId) {
        const profile = profileFromBody(await readBody(req));
        const result = await query(
          'INSERT INTO species_profiles (id, owner_user_id, payload) VALUES ($1, $2, $3) RETURNING id',
          [randomUUID(), user.id, profile],
        );
        send(res, 201, { id: result.rows[0].id, ...profile });
        return;
      }
      if (profileId && req.method === 'PUT') {
        const profile = profileFromBody(await readBody(req));
        const result = await query(
          `UPDATE species_profiles SET payload = $1, updated_at = NOW()
            WHERE id = $2 AND ($3 = 'admin' OR owner_user_id = $4)
            RETURNING id`,
          [profile, profileId, user.role, user.id],
        );
        if (!result.rowCount) throw new ApiError(404, 'Profil introuvable.');
        send(res, 200, { id: profileId, ...profile });
        return;
      }
      if (profileId && req.method === 'DELETE') {
        const result = await query(
          `DELETE FROM species_profiles
            WHERE id = $1 AND ($2 = 'admin' OR owner_user_id = $3)
            RETURNING id`,
          [profileId, user.role, user.id],
        );
        if (!result.rowCount) throw new ApiError(404, 'Profil introuvable.');
        send(res, 204);
        return;
      }
    }

    const cycleMatch = pathname.match(/^\/incubators\/([^/]+)\/cycle(?:\/(start|stop|cancel))?$/);
    if (cycleMatch) {
      const incubatorId = decodeURIComponent(cycleMatch[1]);
      await incubatorForUser(user, incubatorId);
      const action = cycleMatch[2];
      if (!action && req.method === 'GET') {
        const cycle = await currentCycle(incubatorId);
        send(res, 200, cycle || { cycle: null, species_profile: null, current_day: 0, total_days: 0 });
        return;
      }
      if (action === 'start' && req.method === 'POST') {
        const body = await readBody(req);
        const profileResult = await query(
          `SELECT id, payload FROM species_profiles
            WHERE id = $1 AND ($2 = 'admin' OR owner_user_id = $3)`,
          [body.species_profile_id, user.role, user.id],
        );
        const profile = profileResult.rows[0];
        if (!profile) throw new ApiError(404, 'Profil d’incubation introuvable.');
        const parsedStartDate = body.start_date ? new Date(body.start_date) : new Date();
        if (Number.isNaN(parsedStartDate.getTime())) throw new ApiError(400, 'Date de début invalide.');
        const startDate = parsedStartDate.toISOString().slice(0, 10);
        const endDate = addDays(startDate, Number(profile.payload.duration_days));
        const cycleId = randomUUID();
        await transaction(async (client) => {
          await client.query(
            "UPDATE incubation_cycles SET status = 'stopped' WHERE incubator_id = $1 AND status = 'active'",
            [incubatorId],
          );
          await client.query(
            `INSERT INTO incubation_cycles (id, incubator_id, profile_id, start_date, end_date)
             VALUES ($1, $2, $3, $4, $5)`,
            [cycleId, incubatorId, profile.id, startDate, endDate],
          );
          await logEvent(incubatorId, 'cycle', `Cycle démarré : ${profile.payload.name}`, user.email, client);
        });
        send(res, 201, {
          cycle: { id: cycleId, start_date: startDate, end_date: endDate },
          species_profile: profile.payload,
          current_day: currentDay(startDate),
          total_days: profile.payload.duration_days,
        });
        return;
      }
      if ((action === 'stop' || action === 'cancel') && req.method === 'POST') {
        const status = action === 'stop' ? 'stopped' : 'cancelled';
        const result = await transaction(async (client) => {
          const updated = await client.query(
            `UPDATE incubation_cycles SET status = $1
              WHERE incubator_id = $2 AND status = 'active' RETURNING id`,
            [status, incubatorId],
          );
          if (updated.rowCount) {
            await logEvent(incubatorId, 'cycle', `Cycle ${action === 'stop' ? 'arrêté' : 'annulé'}`, user.email, client);
          }
          return updated;
        });
        if (!result.rowCount) throw new ApiError(404, 'Aucun cycle actif.');
        send(res, 200, { status });
        return;
      }
    }

    const telemetryMatch = pathname.match(/^\/incubators\/([^/]+)\/telemetry\/(live|history|history\/export|tilt|hatch)$/);
    if (telemetryMatch) {
      const incubatorId = decodeURIComponent(telemetryMatch[1]);
      await incubatorForUser(user, incubatorId);
      const action = telemetryMatch[2];
      if (action === 'live' && req.method === 'GET') {
        const result = await query(
          `SELECT payload, recorded_at FROM incubator_latest_readings
            WHERE incubator_id = $1`,
          [incubatorId],
        );
        const latest = result.rows[0];
        const timestamp = latest?.recorded_at ?? null;
        const online = Boolean(timestamp && Date.now() - new Date(timestamp).getTime() < 20000);
        send(res, 200, {
          status: online ? 'online' : 'offline',
          latest_reading: latest ? { ...latest.payload, timestamp } : null,
          next_turning_at: null,
        });
        return;
      }
      if ((action === 'history' || action === 'history/export') && req.method === 'GET') {
        const period = searchParams.get('period') || '24h';
        let result;
        if (period === '24h' || period === '7d' || period === '30d') {
          const interval = period === '24h' ? '1 day' : period === '7d' ? '7 days' : '30 days';
          result = await query(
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
          result = await query(
            `SELECT payload, recorded_at FROM telemetry_readings
              WHERE incubator_id = $1
                AND recorded_at >= $2::date
                AND recorded_at < ($3::date + INTERVAL '1 day')
              ORDER BY recorded_at`,
            [incubatorId, dates[0], dates[1]],
          );
        }
        send(res, 200, result.rows.map((row) => ({ ...row.payload, timestamp: row.recorded_at })));
        return;
      }
      if (action === 'tilt' && req.method === 'POST') {
        const command = await createCommand(incubatorId, 'turning_motor', 'trigger', user.email);
        send(res, 202, command);
        return;
      }
      if (action === 'hatch' && req.method === 'POST') {
        throw new ApiError(501, 'Cette commande n’est pas prise en charge par le firmware actuel.');
      }
    }

    const alarmPath = pathname.match(/^\/incubators\/([^/]+)\/alarms(?:\/summary|\/([^/]+)\/resolve)?$/);
    if (alarmPath) {
      const incubatorId = decodeURIComponent(alarmPath[1]);
      await incubatorForUser(user, incubatorId);
      if (pathname.endsWith('/summary') && req.method === 'GET') {
        const result = await query(
          `SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active,
                  COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved
             FROM incubator_alarms WHERE incubator_id = $1`,
          [incubatorId],
        );
        send(res, 200, result.rows[0]);
        return;
      }
      if (alarmPath[2] && req.method === 'POST') {
        const result = await query(
          `UPDATE incubator_alarms
              SET status = 'resolved', resolved_at = NOW()
            WHERE id = $1 AND incubator_id = $2 AND status = 'active'
            RETURNING id`,
          [decodeURIComponent(alarmPath[2]), incubatorId],
        );
        if (!result.rowCount) throw new ApiError(404, 'Alarme active introuvable.');
        send(res, 200, { status: 'resolved' });
        return;
      }
      if (req.method === 'GET') {
        const result = await query(
          `SELECT id, code, message, severity, status, triggered_at
             FROM incubator_alarms WHERE incubator_id = $1
            ORDER BY triggered_at DESC LIMIT 200`,
          [incubatorId],
        );
        send(res, 200, result.rows);
        return;
      }
    }

    const commandsPath = pathname.match(/^\/incubators\/([^/]+)\/commands$/);
    if (commandsPath && req.method === 'POST') {
      const incubatorId = decodeURIComponent(commandsPath[1]);
      await incubatorForUser(user, incubatorId);
      const body = await readBody(req);
      const command = await createCommand(
        incubatorId,
        String(body.actuator),
        String(body.action),
        user.email,
      );
      send(res, 202, command);
      return;
    }

    const schedulesPath = pathname.match(/^\/incubators\/([^/]+)\/turning-schedules(?:\/([^/]+))?$/);
    if (schedulesPath) {
      const incubatorId = decodeURIComponent(schedulesPath[1]);
      await incubatorForUser(user, incubatorId);
      const scheduleId = schedulesPath[2] ? decodeURIComponent(schedulesPath[2]) : null;
      if (!scheduleId && req.method === 'GET') {
        const result = await query(
          `SELECT id, scheduled_at, status FROM turning_schedules
            WHERE incubator_id = $1 AND status IN ('pending', 'queued')
            ORDER BY scheduled_at`,
          [incubatorId],
        );
        send(res, 200, result.rows);
        return;
      }
      if (!scheduleId && req.method === 'POST') {
        const body = await readBody(req);
        const scheduledAt = new Date(body.scheduled_at);
        if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
          throw new ApiError(400, 'La date de retournement doit être dans le futur.');
        }
        const result = await query(
          `INSERT INTO turning_schedules (id, incubator_id, scheduled_at)
           VALUES ($1, $2, $3) RETURNING id, scheduled_at, status`,
          [randomUUID(), incubatorId, scheduledAt.toISOString()],
        );
        send(res, 201, result.rows[0]);
        return;
      }
      if (scheduleId && req.method === 'DELETE') {
        const result = await query(
          `DELETE FROM turning_schedules
            WHERE id = $1 AND incubator_id = $2 AND status = 'pending'
            RETURNING id`,
          [scheduleId, incubatorId],
        );
        if (!result.rowCount) throw new ApiError(404, 'Retournement planifié introuvable.');
        send(res, 204);
        return;
      }
    }

    const settingsPath = pathname.match(/^\/incubators\/([^/]+)\/settings\/(auto-turn|sync-ntp|events|firmware-config)$/);
    if (settingsPath) {
      const incubatorId = decodeURIComponent(settingsPath[1]);
      await incubatorForUser(user, incubatorId);
      const action = settingsPath[2];
      if (action === 'auto-turn' && req.method === 'GET') {
        const result = await query(
          'SELECT settings FROM incubator_settings WHERE incubator_id = $1',
          [incubatorId],
        );
        send(res, 200, result.rows[0]?.settings ?? { enabled: true, frequency_hours: 3 });
        return;
      }
      if (action === 'auto-turn' && req.method === 'PUT') {
        const body = await readBody(req);
        const frequency = Number(body.frequency_hours);
        if (!Number.isInteger(frequency) || frequency < 1 || frequency > 24
          || typeof body.enabled !== 'boolean') {
          throw new ApiError(400, 'Fréquence de retournement invalide.');
        }
        const settings = { enabled: body.enabled, frequency_hours: frequency };
        await transaction(async (client) => {
          await client.query(
            `INSERT INTO incubator_settings (incubator_id, settings)
             VALUES ($1, $2)
             ON CONFLICT (incubator_id) DO UPDATE
               SET settings = EXCLUDED.settings, updated_at = NOW()`,
            [incubatorId, settings],
          );
          await insertCommand(client, incubatorId, 'turn_interval', String(frequency));
          await insertCommand(client, incubatorId, 'turn_auto', body.enabled ? 'on' : 'off');
          await logEvent(incubatorId, 'consigne', `Retournement automatique : ${frequency} h`, user.email, client);
        });
        send(res, 200, settings);
        return;
      }
      if (action === 'events' && req.method === 'GET') {
        const result = await query(
          `SELECT id, type, message, actor AS "user", created_at AS timestamp
             FROM incubator_events WHERE incubator_id = $1
            ORDER BY created_at DESC LIMIT 200`,
          [incubatorId],
        );
        send(res, 200, result.rows);
        return;
      }
      if (action === 'firmware-config' && req.method === 'GET') {
        const result = await query(
          'SELECT settings FROM incubator_settings WHERE incubator_id = $1',
          [incubatorId],
        );
        send(res, 200, result.rows[0]?.settings ?? { enabled: true, frequency_hours: 3 });
        return;
      }
      if (action === 'sync-ntp' && req.method === 'POST') {
        const command = await createCommand(
          incubatorId,
          'set_time',
          String(Math.floor(Date.now() / 1000)),
          user.email,
        );
        send(res, 202, command);
        return;
      }
    }

    throw new ApiError(404, 'Route API introuvable.');
  } catch (error) {
    if (error.code === '23505') {
      send(res, 409, { detail: 'Cette adresse e-mail est déjà utilisée.' });
      return;
    }
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    if (statusCode >= 500) console.error('Erreur API:', error);
    send(res, statusCode, {
      detail: statusCode >= 500 && statusCode !== 501 && statusCode !== 503
        ? 'Service API indisponible. Vérifiez la configuration du backend.'
        : error.message,
    });
  }
}
