// Ajout d'une couveuse à un compte par son numéro (POST /devices/claim).
//
// La couveuse s'est d'abord présentée seule au serveur, une fois en ligne
// (gateway.js, registerUnclaimed) : son numéro, sa clé et ceux de ses SLAVES
// attendent dans unclaimed_gateways. Le premier compte qui saisit ce numéro en
// devient propriétaire ; ensuite, aucun autre compte ne peut plus l'ajouter
// (le numéro est la clé primaire de incubators). Aucune clé à copier : la clé
// de la couveuse passe directement de l'attente à ses identifiants.
import { randomUUID } from 'node:crypto';
import { withTenant } from './db.js';
import { ApiError, isOnline, parseCouveuseNumber, parseShortNumber } from './validation.js';

// La couveuse doit être en ligne : vue récemment (elle se présente toutes les 10 s).
export const CLAIM_ONLINE_WINDOW_MS = 120000;

const NOT_ONLINE = 'Aucune couveuse en ligne avec ce numéro. Vérifiez le numéro, et que la couveuse est bien passée en ligne (application hors ligne → Mode en ligne).';
const ALREADY_MINE = 'Cette couveuse est déjà dans votre compte.';
const TAKEN = 'Cette couveuse appartient déjà à un autre compte : elle ne peut pas être ajoutée.';
const AMBIGUOUS = 'Plusieurs couveuses en ligne portent ce numéro. Passez une seule d’entre elles en ligne, ajoutez-la, puis les autres.';
const ONLINE_INTERVAL = `${CLAIM_ONLINE_WINDOW_MS / 1000} seconds`;

// Numéro court (INCUB-XXXXXX, fin de l'adresse de la carte) → numéro interne
// d'une couveuse en attente : un MASTER, ou un SLAVE d'un MASTER en attente
// (le MASTER est alors ajouté). Exécuté hors locataire : la liste d'attente
// n'est visible d'aucun compte.
async function resolveShortNumber(db, suffix) {
  const waiting = await db.query(
    `SELECT incubator_id, last_seen_at > NOW() - $2::interval AS online
       FROM unclaimed_gateways
      WHERE RIGHT(hardware_id, 6) = $1
         OR EXISTS (SELECT 1 FROM unnest(node_hws) AS hw WHERE RIGHT(hw, 6) = $1)
      ORDER BY last_seen_at DESC`,
    [suffix, ONLINE_INTERVAL],
  );
  const online = waiting.rows.filter((row) => row.online);
  if (online.length > 1) throw new ApiError(409, AMBIGUOUS);
  return (online[0] ?? waiting.rows[0])?.incubator_id ?? null;
}

function cleanName(value) {
  const name = typeof value === 'string' ? value.trim().slice(0, 80) : '';
  return name.length >= 2 ? name : null;
}

// Couveuse enregistrée dans un autre compte ? Invisible sous RLS : on tente
// l'insertion (ignorée en silence si le numéro existe ailleurs) puis on l'annule.
async function ownedElsewhere(db, incubatorId) {
  await db.query('SAVEPOINT probe');
  const inserted = await db.query(
    `INSERT INTO incubators (id, owner_user_id, name) VALUES ($1, app_current_user(), 'probe')
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [incubatorId],
  );
  await db.query('ROLLBACK TO SAVEPOINT probe');
  return !inserted.rows[0];
}

async function logEvent(db, incubatorId, message, actor) {
  await db.query(
    'INSERT INTO incubator_events (id, incubator_id, type, message, actor) VALUES ($1, $2, $3, $4, $5)',
    [randomUUID(), incubatorId, 'module', message, actor],
  );
}

export async function claimIncubator(user, body) {
  const typed = body?.number ?? body?.incubator_id;
  // Numéro court (INCUB-XXXXXX) ; le numéro interne long reste accepté.
  const longNumber = parseCouveuseNumber(typed);
  const suffix = longNumber ? null : parseShortNumber(typed);
  if (!longNumber && !suffix) {
    throw new ApiError(400, 'Numéro de couveuse invalide : INCUB- suivi de 6 chiffres et lettres, tel qu’affiché par la couveuse (par exemple INCUB-A1B2C3).');
  }

  return withTenant(user.id, async (db, { number, waiting }) => {
    if (!number) {
      // Numéro court d'une couveuse qui n'attend pas : déjà dans ce compte ?
      // (Celles des autres comptes sont invisibles ici.)
      const mine = await db.query('SELECT 1 FROM devices WHERE RIGHT(hardware_id, 6) = $1 LIMIT 1', [suffix]);
      throw new ApiError(mine.rows[0] ? 409 : 404, mine.rows[0] ? ALREADY_MINE : NOT_ONLINE);
    }
    if (!waiting) {
      const mine = await db.query('SELECT id FROM incubators WHERE id = $1', [number]);
      if (mine.rows[0]) throw new ApiError(409, ALREADY_MINE);
      if (await ownedElsewhere(db, number)) throw new ApiError(409, TAKEN);
      throw new ApiError(404, NOT_ONLINE);
    }
    if (!isOnline(waiting.last_seen_at, CLAIM_ONLINE_WINDOW_MS)) {
      throw new ApiError(409, 'Cette couveuse n’est pas en ligne en ce moment. Vérifiez son Wi-Fi, puis réessayez.');
    }

    // Numéro du MASTER (même si l'utilisateur a saisi celui d'un de ses SLAVES).
    const masterId = waiting.incubator_id;
    const existing = await db.query('SELECT id, name FROM incubators WHERE id = $1', [masterId]);
    let incubator = existing.rows[0];
    const holder = (await db.query(
      'SELECT id, hardware_id, last_seen_at FROM devices WHERE incubator_id = $1', [masterId],
    )).rows[0];
    if (incubator) {
      // Déjà dans ce compte. Réajout accepté seulement si le module qui la
      // représentait ne se synchronise plus (carte remplacée, clé perdue).
      if (holder && isOnline(holder.last_seen_at)) throw new ApiError(409, ALREADY_MINE);
    } else {
      const created = await db.query(
        `INSERT INTO incubators (id, owner_user_id, name) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO NOTHING RETURNING id, name`,
        [masterId, user.id, cleanName(body?.name) ?? waiting.name ?? 'Couveuse'],
      );
      incubator = created.rows[0];
      if (!incubator) throw new ApiError(409, TAKEN);
    }

    // Module de la couveuse : celui de cette adresse s'il est déjà dans le
    // compte (ancien SLAVE, couveuse retirée puis rajoutée), sinon un nouveau.
    const sameBoard = (await db.query('SELECT id FROM devices WHERE hardware_id = $1', [waiting.hardware_id])).rows[0];
    if (holder && holder.id !== sameBoard?.id) {
      // Ancien module de cette couveuse : il ne la représente plus.
      await db.query('DELETE FROM devices WHERE id = $1', [holder.id]);
    }
    let deviceId = sameBoard?.id;
    if (deviceId) {
      await db.query(
        `UPDATE devices SET role = 'master', gateway_id = NULL, incubator_id = $2,
                fw_version = COALESCE($3, fw_version), last_seen_at = $4, link_online = TRUE
          WHERE id = $1`,
        [deviceId, masterId, waiting.fw_version, waiting.last_seen_at],
      );
    } else {
      deviceId = randomUUID();
      try {
        await db.query(
          `INSERT INTO devices (id, owner_user_id, hardware_id, role, incubator_id, fw_version, last_seen_at, link_online)
           VALUES ($1, $2, $3, 'master', $4, $5, $6, TRUE)`,
          [deviceId, user.id, waiting.hardware_id, masterId, waiting.fw_version, waiting.last_seen_at],
        );
      } catch (error) {
        if (error.code === '23505') throw new ApiError(409, TAKEN);  // carte d'un autre compte
        throw error;
      }
    }
    // La clé créée par la couveuse devient la sienne dans ce compte.
    await db.query('DELETE FROM device_credentials WHERE device_id = $1', [deviceId]);
    await db.query(
      `INSERT INTO device_credentials (device_id, hardware_id, owner_user_id, key_hash)
       VALUES ($1, $2, $3, $4)`,
      [deviceId, waiting.hardware_id, user.id, waiting.key_hash],
    );
    await logEvent(db, masterId, 'Couveuse ajoutée au compte par son numéro', user.email);
    return [201, {
      incubator: { id: incubator.id, name: incubator.name },
      slaves: waiting.node_ids.length,
    }];
  }, async (db) => {
    // Rôle de connexion : la couveuse en attente, retirée de l'attente (annulé
    // si l'ajout échoue). Verrou : deux comptes simultanés ne l'ajoutent pas tous deux.
    const number = longNumber ?? await resolveShortNumber(db, suffix);
    if (!number) return { number: null, waiting: null };
    const found = await db.query(
      `SELECT incubator_id, hardware_id, key_hash, name, fw_version, node_ids, last_seen_at
         FROM unclaimed_gateways
        WHERE incubator_id = $1 OR node_ids @> ARRAY[$1]::text[]
        ORDER BY (incubator_id = $1) DESC, last_seen_at DESC
        LIMIT 1
        FOR UPDATE`,
      [number],
    );
    const waiting = found.rows[0] ?? null;
    if (waiting) await db.query('DELETE FROM unclaimed_gateways WHERE incubator_id = $1', [waiting.incubator_id]);
    return { number, waiting };
  });
}
