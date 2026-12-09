import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { hashPassword } from './security.js';
import { BASE_SCHEMA, MIGRATIONS } from './schema.js';

let pool;
let schemaPromise;
let tenantRoleAvailable = false;
const MIGRATION_LOCK_KEY = 727274001;

function getPool() {
  if (!process.env.DATABASE_URL) {
    const error = new Error('DATABASE_URL n’est pas configurée.');
    error.statusCode = 503;
    throw error;
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
    });
  }
  return pool;
}

async function applyMigrations(database) {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    // Un seul démarrage à la fois : plusieurs instances serverless démarrant en
    // même temps sur une base neuve feraient échouer les CREATE IF NOT EXISTS
    // concurrents (conflit sur le catalogue PostgreSQL).
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query(BASE_SCHEMA);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    const applied = new Set((await client.query('SELECT version FROM schema_migrations')).rows
      .map((row) => row.version));
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)',
        [migration.version, migration.name]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  const role = await database.query(
    "SELECT pg_has_role(current_user, 'couveuse_tenant', 'MEMBER') AS member "
    + "FROM pg_roles WHERE rolname = 'couveuse_tenant'",
  );
  tenantRoleAvailable = Boolean(role.rows[0]?.member);
}

async function initializeSchema() {
  const database = getPool();
  await applyMigrations(database);

  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (Boolean(email) !== Boolean(password)) {
    const error = new Error('BOOTSTRAP_ADMIN_EMAIL et BOOTSTRAP_ADMIN_PASSWORD doivent être définis ensemble.');
    error.statusCode = 503;
    throw error;
  }
  if (email && password) {
    if (password.length < 8) {
      const error = new Error('Le mot de passe admin initial doit contenir au moins 8 caractères.');
      error.statusCode = 503;
      throw error;
    }
    const passwordHash = await hashPassword(password);
    await database.query(
      `INSERT INTO app_users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'admin')
       ON CONFLICT (email) DO UPDATE
         SET role = 'admin',
             password_hash = CASE
               WHEN app_users.role = 'admin' THEN app_users.password_hash
               ELSE EXCLUDED.password_hash
             END`,
      [randomUUID(), 'Administrateur', email, passwordHash],
    );
  }
}

export async function ensureDatabase() {
  if (!schemaPromise) schemaPromise = initializeSchema();
  try {
    await schemaPromise;
  } catch (error) {
    schemaPromise = null;
    throw error;
  }
}

export async function query(text, values = []) {
  await ensureDatabase();
  return getPool().query(text, values);
}

export async function transaction(callback) {
  await ensureDatabase();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Exécute fn dans une transaction limitée aux données d'un seul compte.
// La RLS PostgreSQL filtre toutes les tables métier : même une requête
// applicative oubliant un filtre ne peut ni lire ni modifier un autre compte.
// prelude (facultatif) s'exécute d'abord, dans la même transaction, avec le
// rôle de connexion : tables hors locataire (couveuses en attente d'ajout).
// Son résultat est passé à fn.
export async function withTenant(userId, fn, prelude) {
  if (!userId) throw new Error('Contexte locataire manquant.');
  return transaction(async (client) => {
    const before = prelude ? await prelude(client) : undefined;
    if (tenantRoleAvailable) await client.query('SET LOCAL ROLE couveuse_tenant');
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    return fn(client, before);
  });
}

export async function rlsStatus() {
  await ensureDatabase();
  const result = await getPool().query(
    'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user',
  );
  const bypass = Boolean(result.rows[0]?.rolsuper || result.rows[0]?.rolbypassrls);
  return tenantRoleAvailable ? 'enforced' : bypass ? 'bypassed' : 'enforced';
}
