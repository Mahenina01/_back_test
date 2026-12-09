// Endpoint unique du MASTER : POST /gateway/sync (toutes les 5 s).
// Un seul aller-retour HTTPS transporte, dans les deux sens :
//   MASTER → API : état des modules, mesures temps réel, journal horodaté
//                  (rattrapage après coupure), états des commandes ;
//   API → MASTER : commandes à transmettre (ciblées par adresse MAC), heure serveur.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { query, withTenant } from './db.js';
import {
  ApiError,
  COMMAND_MAX_DELIVERIES,
  COMMAND_REDELIVERY_SECONDS,
  COMMAND_REPOLL_SECONDS,
  COMMAND_RESULT_TIMEOUT_SECONDS,
  COMMAND_STATES,
  COMMAND_TTL_SECONDS,
  DEVICE_REPORTABLE_STATES,
  EXPIRING_ACTUATORS,
  isUuid,
  normalizeHardwareId,
  normalizeIncubatorId,
  readingFromDevice,
} from './validation.js';

const MAX_NODES = 20;       // limite de pairs ESP-NOW
const MAX_RECORDS = 200;
const MAX_UPDATES = 50;
const MAX_FUTURE_SKEW_S = 300;

export function hashDeviceKey(key) {
  return createHash('sha256').update(String(key)).digest('hex');
}

export function generateDeviceKey() {
  return randomBytes(32).toString('base64url');
}

// Authentifie la passerelle avec SA clé (jamais une clé partagée entre comptes).
// La clé est liée à une couveuse (CLOUD_INCUBATOR_ID) ; l'adresse matérielle
// du module est relevée au premier contact puis ne peut plus changer.
// Clé inconnue mais numéro de couveuse annoncé : couveuse pas encore ajoutée
// à un compte (ou retirée). Elle a créé sa propre clé et attend qu'un compte
// saisisse son numéro (voir registerUnclaimed et claim.js).
export async function authenticateGateway(req) {
  const hardwareId = normalizeHardwareId(req.headers['x-device-id']);
  const key = req.headers['x-device-key'];
  if (!hardwareId || typeof key !== 'string' || key.length < 20 || key.length > 200) {
    throw new ApiError(401, 'Identifiants du module invalides.');
  }
  const keyHash = hashDeviceKey(key);
  // Lecture hors contexte locataire (rôle propriétaire de la table) : c'est
  // précisément ce qui permet de déterminer le locataire. La clé (256 bits
  // aléatoires) est recherchée par son empreinte.
  const result = await query(
    'SELECT device_id, owner_user_id, hardware_id FROM device_credentials WHERE key_hash = $1',
    [keyHash],
  );
  const credential = result.rows[0];
  if (!credential) {
    const incubatorId = normalizeIncubatorId(req.headers['x-incubator-id']);
    if (!incubatorId) throw new ApiError(401, 'Identifiants du module invalides.');
    return { unclaimed: true, hardwareId, incubatorId, keyHash };
  }
  if (credential.hardware_id && credential.hardware_id !== hardwareId) {
    throw new ApiError(401, 'Identifiants du module invalides.');
  }
  return {
    deviceId: credential.device_id,
    ownerId: credential.owner_user_id,
    hardwareId,
    keyHash,
    firstContact: !credential.hardware_id,
  };
}

export const NUMBER_TAKEN = 'Numéro de couveuse déjà utilisé par une autre couveuse.';
let unclaimedCleanupCount = 0;

// Couveuse en ligne sans propriétaire : elle est notée (numéro, adresse, clé,
// numéros de ses SLAVES) puis attend qu'un compte l'ajoute. Rien d'autre n'est
// enregistré : ses mesures restent dans son journal jusqu'à l'ajout.
// beforeInsert : limite de débit, appliquée aux seules nouvelles couveuses.
async function registerUnclaimed(gateway, nodes, fwVersion, beforeInsert) {
  const ownNode = nodes.find((node) => normalizeHardwareId(node?.hw) === gateway.hardwareId);
  const nodeIds = [...new Set(nodes.map((node) => normalizeIncubatorId(node?.id))
    .filter((id) => id && id !== gateway.incubatorId))];
  const nodeHws = [...new Set(nodes.map((node) => normalizeHardwareId(node?.hw))
    .filter((hw) => hw && hw !== gateway.hardwareId))];
  const known = await query('SELECT key_hash FROM unclaimed_gateways WHERE incubator_id = $1', [gateway.incubatorId]);
  if (known.rows[0] && known.rows[0].key_hash !== gateway.keyHash) throw new ApiError(409, NUMBER_TAKEN);
  if (!known.rows[0]) {
    await beforeInsert?.();
    // Même couveuse annoncée sous un autre numéro (numéro changé sur place).
    await query('DELETE FROM unclaimed_gateways WHERE key_hash = $1', [gateway.keyHash]);
  }
  const saved = await query(
    `INSERT INTO unclaimed_gateways (incubator_id, hardware_id, key_hash, name, fw_version, node_ids, node_hws)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (incubator_id) DO UPDATE
       SET hardware_id = EXCLUDED.hardware_id, name = EXCLUDED.name, fw_version = EXCLUDED.fw_version,
           node_ids = EXCLUDED.node_ids, node_hws = EXCLUDED.node_hws, last_seen_at = NOW()
       WHERE unclaimed_gateways.key_hash = EXCLUDED.key_hash
     RETURNING incubator_id`,
    [gateway.incubatorId, gateway.hardwareId, gateway.keyHash, nodeName(ownNode?.name, null),
      typeof fwVersion === 'string' ? fwVersion.slice(0, 32) : null, nodeIds, nodeHws],
  );
  if (!saved.rows[0]) throw new ApiError(409, NUMBER_TAKEN);
  unclaimedCleanupCount += 1;
  if (unclaimedCleanupCount >= 200) {
    unclaimedCleanupCount = 0;
    await query("DELETE FROM unclaimed_gateways WHERE last_seen_at < NOW() - INTERVAL '30 days'");
  }
  // records_ack = 0 : la couveuse garde son journal, transmis après l'ajout.
  return {
    server_time: Math.floor(Date.now() / 1000),
    claimed: false,
    records_ack: 0,
    rejected_nodes: [],
    nodes: [],
    commands: [],
  };
}

function nodeName(value, fallback) {
  const name = typeof value === 'string' ? value.trim().slice(0, 80) : '';
  return name.length >= 2 ? name : fallback;
}

// Rattache un module à la couveuse dont il porte le CLOUD_INCUBATOR_ID.
// La couveuse est créée si elle n'existe pas encore dans le compte (couveuse
// configurée localement avant d'être connue du Cloud). Refus si l'identifiant
// appartient à un autre compte ou à un autre module (doublon d'identifiant).
async function bindIncubator(db, device, logicalId, name, ownerId) {
  if (!logicalId || device.incubator_id === logicalId) return 'ok';
  const refuse = async (reason) => {
    // Le module ne porte plus l'identifiant de son ancienne couveuse : ses
    // mesures ne doivent pas y être enregistrées tant que le conflit dure.
    if (device.incubator_id) {
      await db.query('UPDATE devices SET incubator_id = NULL WHERE id = $1', [device.id]);
      device.incubator_id = null;
    }
    return reason;
  };
  // RLS : visible = couveuse de ce compte ; sinon l'insertion échoue en
  // silence si l'identifiant appartient à un autre compte (clé primaire).
  const known = await db.query('SELECT id FROM incubators WHERE id = $1', [logicalId]);
  if (!known.rows[0]) {
    const created = await db.query(
      `INSERT INTO incubators (id, owner_user_id, name) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [logicalId, ownerId, nodeName(name, 'Couveuse')],
    );
    if (!created.rows[0]) return refuse('foreign');
    await logEvent(db, logicalId, 'module', 'Couveuse détectée par le réseau local', 'MASTER');
  }
  const holder = await db.query('SELECT id FROM devices WHERE incubator_id = $1 AND id <> $2', [logicalId, device.id]);
  if (holder.rows[0]) return refuse('conflict');
  await db.query('UPDATE devices SET incubator_id = $1 WHERE id = $2', [logicalId, device.id]);
  device.incubator_id = logicalId;
  return 'ok';
}

function asArray(value, max, label) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ApiError(400, `${label} doit être une liste.`);
  if (value.length > max) throw new ApiError(413, `${label} : ${max} éléments au maximum.`);
  return value;
}

function boundedSeconds(value, max = 86400) {
  return Number.isFinite(value) && value >= 0 ? Math.min(value, max) : 0;
}

async function logEvent(db, incubatorId, type, message, actor) {
  await db.query(
    'INSERT INTO incubator_events (id, incubator_id, type, message, actor) VALUES ($1, $2, $3, $4, $5)',
    [randomUUID(), incubatorId, type, message, actor],
  );
}

export async function updateAlarms(db, incubatorId, reading) {
  const conditions = [
    ['sensor_fault', Boolean(reading.sensor_fault), 'Défaut de sonde détecté', 'critique'],
    ['temp_high', Boolean(reading.temp_high_alarm), 'Température critique haute (chauffage coupé)', 'critique'],
    ['temp_low', Boolean(reading.temp_low_alarm), 'Température basse', 'élevée'],
    ['water_empty', Boolean(reading.water_level_empty), 'Réservoir d’eau vide', 'élevée'],
    ['water_low', Boolean(reading.water_level_low) && !reading.water_level_empty, 'Niveau d’eau bas', 'moyenne'],
    ['motor_fault', Boolean(reading.motor_fault), 'Défaut du moteur de retournement', 'élevée'],
  ];
  for (const [code, active, message, severity] of conditions) {
    if (active) {
      await db.query(
        `INSERT INTO incubator_alarms (id, incubator_id, code, message, severity)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (incubator_id, code) WHERE status = 'active' DO NOTHING`,
        [randomUUID(), incubatorId, code, message, severity],
      );
    } else {
      await db.query(
        `UPDATE incubator_alarms SET status = 'resolved', resolved_at = NOW()
          WHERE incubator_id = $1 AND code = $2 AND status = 'active'`,
        [incubatorId, code],
      );
    }
  }
}

// Associe chaque module annoncé par le MASTER à son identité en base.
// Un module déjà enregistré dans un AUTRE compte est refusé (anti-usurpation).
async function resolveNodes(db, master, nodes, fwVersion) {
  const byHw = new Map([[master.hardware_id, master]]);
  const rejected = [];

  await db.query(
    `UPDATE devices SET last_seen_at = NOW(), link_online = TRUE,
            fw_version = COALESCE($2, fw_version)
      WHERE id = $1`,
    [master.id, typeof fwVersion === 'string' ? fwVersion.slice(0, 32) : null],
  );

  for (const node of nodes) {
    const hw = normalizeHardwareId(node?.hw);
    if (!hw) continue;
    let device = byHw.get(hw);
    if (!device) {
      const existing = await db.query(
        'SELECT id, hardware_id, role, gateway_id, incubator_id FROM devices WHERE hardware_id = $1',
        [hw],
      );
      device = existing.rows[0];
      if (!device) {
        const inserted = await db.query(
          `INSERT INTO devices (id, owner_user_id, hardware_id, role, gateway_id)
           VALUES ($1, $2, $3, 'slave', $4)
           ON CONFLICT (hardware_id) DO NOTHING
           RETURNING id, hardware_id, role, gateway_id, incubator_id`,
          [randomUUID(), master.owner_user_id, hw, master.id],
        );
        device = inserted.rows[0];
        if (!device) {
          rejected.push(hw); // MAC enregistrée par un autre compte : invisible ici
          continue;
        }
      } else if (device.role !== 'slave' || device.gateway_id !== master.id) {
        // Organisation modifiée localement (même compte) : ce module est
        // désormais un SLAVE de ce MASTER (rétrogradé ou rattaché ailleurs).
        await db.query("UPDATE devices SET role = 'slave', gateway_id = $1 WHERE id = $2", [master.id, device.id]);
        device.role = 'slave';
        device.gateway_id = master.id;
      }
      byHw.set(hw, device);
    }
    if (device.id !== master.id) {
      const binding = await bindIncubator(db, device, normalizeIncubatorId(node.id), node.name, master.owner_user_id);
      if (binding !== 'ok') {
        rejected.push(hw); // identifiant d'un autre compte, ou déjà porté par un autre module
        continue;
      }
    }
    if (device.id !== master.id) {
      const online = node.online === true;
      const lastSeen = boundedSeconds(node.last_seen_s);
      await db.query(
        `UPDATE devices
            SET link_online = $2,
                last_seen_at = CASE WHEN $4::boolean THEN NOW() - make_interval(secs => $3) ELSE last_seen_at END,
                fw_version = COALESCE($5, fw_version)
          WHERE id = $1`,
        [device.id, online, lastSeen, online || Number.isFinite(node.last_seen_s),
          typeof node.fw_version === 'string' ? node.fw_version.slice(0, 32) : null],
      );
    }
  }
  return { byHw, rejected };
}

async function storeLiveReadings(db, nodes, byHw) {
  let invalid = 0;
  for (const node of nodes) {
    const device = byHw.get(normalizeHardwareId(node?.hw));
    if (!device?.incubator_id || !node.live || node.online === false) continue;
    let reading;
    try {
      reading = readingFromDevice(node.live);
    } catch {
      invalid += 1;
      continue;
    }
    const age = boundedSeconds(node.last_seen_s, 3600);
    await db.query(
      `INSERT INTO incubator_latest_readings (incubator_id, device_id, recorded_at, payload)
       VALUES ($1, $2, NOW() - make_interval(secs => $3), $4)
       ON CONFLICT (incubator_id) DO UPDATE
         SET recorded_at = EXCLUDED.recorded_at, payload = EXCLUDED.payload, device_id = EXCLUDED.device_id`,
      [device.incubator_id, device.id, age, reading],
    );
    await updateAlarms(db, device.incubator_id, reading);
  }
  return invalid;
}

// Journal horodaté : idempotent grâce à (module, journal, séquence).
// Un enregistrement invalide est compté puis écarté, jamais bloquant :
// sinon il bloquerait indéfiniment la file d'envoi du MASTER.
async function storeRecords(db, records, byHw) {
  const stats = { stored: 0, duplicate: 0, unassigned: 0, invalid: 0, unknown_device: 0 };
  const rows = { incubator: [], device: [], journal: [], seq: [], at: [], payload: [] };
  const nowS = Date.now() / 1000;

  for (const record of records) {
    const device = byHw.get(normalizeHardwareId(record?.hw));
    if (!device) { stats.unknown_device += 1; continue; }
    if (!device.incubator_id) { stats.unassigned += 1; continue; }
    const journal = Number(record.j);
    const seq = Number(record.s);
    if (!Number.isSafeInteger(journal) || journal < 0 || journal > 0xffffffff
      || !Number.isSafeInteger(seq) || seq < 1 || seq > 0xffffffff) {
      stats.invalid += 1;
      continue;
    }
    let reading;
    try {
      reading = readingFromDevice(record);
    } catch {
      stats.invalid += 1;
      continue;
    }
    const measuredAt = Number(record.t);
    // Horloge du module non synchronisée ou incohérente : heure de réception.
    const timeValid = record.tv === true && Number.isFinite(measuredAt)
      && measuredAt > 1577836800 && measuredAt < nowS + MAX_FUTURE_SKEW_S;
    if (!timeValid) reading.time_estimated = true;
    rows.incubator.push(device.incubator_id);
    rows.device.push(device.id);
    rows.journal.push(journal);
    rows.seq.push(seq);
    rows.at.push(new Date((timeValid ? measuredAt : nowS) * 1000).toISOString());
    rows.payload.push(JSON.stringify(reading));
  }

  if (rows.seq.length) {
    const inserted = await db.query(
      `INSERT INTO telemetry_readings (incubator_id, device_id, journal_id, record_seq, recorded_at, payload)
       SELECT * FROM unnest($1::text[], $2::uuid[], $3::bigint[], $4::bigint[], $5::timestamptz[], $6::jsonb[])
       ON CONFLICT (device_id, journal_id, record_seq) WHERE record_seq IS NOT NULL DO NOTHING`,
      [rows.incubator, rows.device, rows.journal, rows.seq, rows.at, rows.payload],
    );
    stats.stored = inserted.rowCount;
    stats.duplicate = rows.seq.length - inserted.rowCount;
  }
  return stats;
}

// Les états ne progressent que vers l'avant ; un état final ne change plus.
async function applyCommandUpdates(db, updates, chainIds) {
  let applied = 0;
  for (const update of updates) {
    if (!isUuid(update?.id) || !DEVICE_REPORTABLE_STATES.includes(update.status)) continue;
    const detail = typeof update.detail === 'string' ? update.detail.slice(0, 120) : null;
    const result = await db.query(
      `UPDATE device_commands
          SET status = $2,
              status_detail = COALESCE($3, status_detail),
              updated_at = NOW(),
              acknowledged_at = CASE WHEN $2 IN ('acknowledged', 'failed') THEN NOW() ELSE acknowledged_at END
        WHERE id = $1
          AND target_device_id = ANY($4::uuid[])
          AND array_position($5::text[], status) < array_position($5::text[], $2)
          AND status NOT IN ('acknowledged', 'failed', 'expired')`,
      [update.id, update.status, detail, chainIds, COMMAND_STATES],
    );
    applied += result.rowCount;
  }
  return applied;
}

async function queueDueSchedules(db, chainIds) {
  const due = await db.query(
    `SELECT s.id, s.incubator_id, d.id AS device_id
       FROM turning_schedules s
       JOIN devices d ON d.incubator_id = s.incubator_id
      WHERE d.id = ANY($1::uuid[]) AND s.status = 'pending' AND s.scheduled_at <= NOW()
      FOR UPDATE OF s SKIP LOCKED`,
    [chainIds],
  );
  for (const schedule of due.rows) {
    await db.query(
      `INSERT INTO device_commands (id, incubator_id, actuator, action, target_device_id, created_at)
       VALUES ($1, $2, 'turning_motor', 'trigger', $3, clock_timestamp())`,
      [randomUUID(), schedule.incubator_id, schedule.device_id],
    );
    await db.query("UPDATE turning_schedules SET status = 'queued' WHERE id = $1", [schedule.id]);
  }
}

async function expireCommands(db, chainIds) {
  await db.query(
    `UPDATE device_commands c
        SET status = 'expired', updated_at = NOW(),
            status_detail = CASE
              WHEN d.id IS NULL OR d.incubator_id IS DISTINCT FROM c.incubator_id
                THEN 'Module réassigné à une autre couveuse'
              WHEN c.status = 'pending' THEN 'Non transmise à temps'
              WHEN c.status = 'delivered' THEN 'Non confirmée par le MASTER'
              ELSE 'Aucun résultat du module' END
       FROM devices d
      WHERE d.id = c.target_device_id
        AND c.target_device_id = ANY($1::uuid[])
        AND c.status IN ('pending', 'delivered', 'received', 'executing')
        AND (
          (c.status IN ('pending', 'delivered') AND d.incubator_id IS DISTINCT FROM c.incubator_id)
          OR (c.status = 'pending' AND c.actuator = ANY($2::text[])
              AND c.created_at < NOW() - make_interval(secs => $3))
          OR (c.status = 'delivered' AND c.delivery_count >= $4
              AND c.delivered_at < NOW() - make_interval(secs => $5))
          OR (c.status IN ('received', 'executing')
              AND COALESCE(c.updated_at, c.delivered_at) < NOW() - make_interval(secs => $6))
        )`,
    [chainIds, EXPIRING_ACTUATORS, COMMAND_TTL_SECONDS, COMMAND_MAX_DELIVERIES,
      COMMAND_REDELIVERY_SECONDS, COMMAND_RESULT_TIMEOUT_SECONDS],
  );
}

async function deliverCommands(db, chainIds) {
  // Nouvelles commandes + commandes remises au MASTER sans confirmation de
  // réception par le module (MASTER redémarré, réponse HTTP perdue...).
  // Le firmware dédoublonne par identifiant. set_time reçoit l'heure du
  // serveur au moment de la livraison.
  const result = await db.query(
    `WITH next_commands AS (
       SELECT c.id FROM device_commands c
         JOIN devices d ON d.id = c.target_device_id AND d.incubator_id = c.incubator_id
        WHERE c.target_device_id = ANY($1::uuid[])
          AND (c.status = 'pending'
               OR (c.status = 'delivered' AND c.delivery_count < $2
                   AND c.delivered_at < NOW() - make_interval(secs => $3))
               -- Interrogation : reçue mais sans résultat (MASTER redémarré entre-temps).
               OR (c.status IN ('received', 'executing')
                   AND c.delivered_at < NOW() - make_interval(secs => $4)
                   AND COALESCE(c.updated_at, c.delivered_at) < NOW() - make_interval(secs => $4)))
        ORDER BY c.created_at
        LIMIT 20
        FOR UPDATE OF c SKIP LOCKED
     )
     UPDATE device_commands AS command
        SET status = CASE WHEN command.status IN ('received', 'executing')
                          THEN command.status ELSE 'delivered' END,
            delivered_at = NOW(),
            -- updated_at n'est pas rafraîchi par une interrogation : le délai de
            -- résultat continue de courir.
            updated_at = CASE WHEN command.status IN ('received', 'executing')
                              THEN command.updated_at ELSE NOW() END,
            delivery_count = command.delivery_count
                             + CASE WHEN command.status IN ('received', 'executing') THEN 0 ELSE 1 END,
            action = CASE WHEN command.actuator = 'set_time'
                          THEN FLOOR(EXTRACT(EPOCH FROM NOW()))::bigint::text
                          ELSE command.action END
       FROM next_commands, devices d
      WHERE command.id = next_commands.id AND d.id = command.target_device_id
     RETURNING command.id, command.actuator, command.action, command.created_at, d.hardware_id,
               command.status IN ('received', 'executing') AS poll`,
    [chainIds, COMMAND_MAX_DELIVERIES, COMMAND_REDELIVERY_SECONDS, COMMAND_REPOLL_SECONDS],
  );
  return result.rows
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    .map((row) => ({
      id: row.id, hw: row.hardware_id, actuator: row.actuator, action: row.action,
      // poll : le module ne doit PAS exécuter la commande s'il ne la connaît pas,
      // seulement renvoyer son état mémorisé.
      ...(row.poll ? { poll: true } : {}),
    }));
}

export async function gatewaySync(req, body, { beforeRegister } = {}) {
  const gateway = await authenticateGateway(req);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Corps de synchronisation invalide.');
  }
  const nodes = asArray(body.nodes, MAX_NODES, 'nodes');
  if (gateway.unclaimed) return registerUnclaimed(gateway, nodes, body.fw_version, beforeRegister);
  const records = asArray(body.records, MAX_RECORDS, 'records');
  const updates = asArray(body.updates, MAX_UPDATES, 'updates');

  return withTenant(gateway.ownerId, async (db) => {
    const masterResult = await db.query(
      `SELECT id, owner_user_id, hardware_id, role, gateway_id, incubator_id
         FROM devices WHERE id = $1`,
      [gateway.deviceId],
    );
    const master = masterResult.rows[0];
    if (!master) throw new ApiError(401, 'Module MASTER inconnu.');

    // Identifiant logique annoncé par le MASTER (en-tête ou son propre nœud) :
    // la clé ne vaut que pour la couveuse pour laquelle elle a été créée.
    const ownNode = nodes.find((node) => normalizeHardwareId(node?.hw) === gateway.hardwareId);
    const ownId = normalizeIncubatorId(req.headers['x-incubator-id']) ?? normalizeIncubatorId(ownNode?.id);
    if (ownId && master.incubator_id && ownId !== master.incubator_id) {
      throw new ApiError(409, 'Cette clé appartient à une autre couveuse (CLOUD_INCUBATOR_ID différent).');
    }
    if (gateway.firstContact) {
      // Premier contact : l'adresse interne du module est relevée et figée.
      try {
        await db.query('UPDATE devices SET hardware_id = $2 WHERE id = $1', [master.id, gateway.hardwareId]);
        await db.query('UPDATE device_credentials SET hardware_id = $2 WHERE device_id = $1',
          [master.id, gateway.hardwareId]);
      } catch (error) {
        if (error.code === '23505') {
          throw new ApiError(409, 'Ce module est déjà enregistré pour une autre couveuse.');
        }
        throw error;
      }
      master.hardware_id = gateway.hardwareId;
      if (master.incubator_id) {
        await logEvent(db, master.incubator_id, 'module', 'MASTER connecté au Cloud', 'MASTER');
      }
    }
    if (master.role !== 'master') {
      // Couveuse promue MASTER localement (plateforme OFFLINE ou portail).
      await db.query("UPDATE devices SET role = 'master', gateway_id = NULL WHERE id = $1", [master.id]);
      master.role = 'master';
      master.gateway_id = null;
    }
    if (ownId && !master.incubator_id) {
      const binding = await bindIncubator(db, master, ownId, ownNode?.name, master.owner_user_id);
      if (binding !== 'ok') {
        throw new ApiError(409, 'CLOUD_INCUBATOR_ID de ce MASTER déjà utilisé par un autre module ou compte.');
      }
    }

    const { byHw, rejected } = await resolveNodes(db, master, nodes, body.fw_version);
    // Tous les modules rattachés à ce MASTER, y compris ceux absents de ce lot
    // (journal d'un SLAVE déconnecté transmis plus tard).
    const chain = await db.query(
      `SELECT id, owner_user_id, hardware_id, role, gateway_id, incubator_id
         FROM devices WHERE id = $1 OR gateway_id = $1`,
      [master.id],
    );
    const chainIds = chain.rows.map((row) => row.id);
    for (const device of chain.rows) byHw.set(device.hardware_id, device);

    const invalidLive = await storeLiveReadings(db, nodes, byHw);
    const recordStats = await storeRecords(db, records, byHw);
    const updated = await applyCommandUpdates(db, updates, chainIds);
    await queueDueSchedules(db, chainIds);
    await expireCommands(db, chainIds);
    const commands = await deliverCommands(db, chainIds);

    if (rejected.length) {
      const incubators = [...byHw.values()].map((device) => device.incubator_id).filter(Boolean);
      if (incubators[0]) {
        await logEvent(db, incubators[0], 'securite',
          `Module(s) refusé(s) : enregistré(s) dans un autre compte ou CLOUD_INCUBATOR_ID déjà utilisé (${rejected.length})`,
          'MASTER');
      }
    }

    const assignment = await db.query(
      'SELECT hardware_id, incubator_id FROM devices WHERE id = ANY($1::uuid[])',
      [chainIds],
    );
    return {
      server_time: Math.floor(Date.now() / 1000),
      claimed: true,
      records_ack: records.length,
      records: recordStats,
      invalid_live: invalidLive,
      updates_applied: updated,
      rejected_nodes: rejected,
      nodes: assignment.rows.map((row) => ({ hw: row.hardware_id, assigned: Boolean(row.incubator_id) })),
      commands,
    };
  // Couveuse ajoutée pendant qu'elle se présentait encore comme « en attente » :
  // cette trace n'a plus lieu d'être (rôle de connexion, même transaction).
  }, (db) => db.query('DELETE FROM unclaimed_gateways WHERE key_hash = $1', [gateway.keyHash]));
}
