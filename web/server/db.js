import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { hashPassword } from './security.js';

let pool;
let schemaPromise;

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

async function initializeSchema() {
  const database = getPool();
  await database.query(`
    CREATE TABLE IF NOT EXISTS app_users (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS auth_rate_limits (
      bucket_key TEXT PRIMARY KEY,
      window_started_at TIMESTAMPTZ NOT NULL,
      attempt_count INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS incubators (
      id TEXT PRIMARY KEY,
      owner_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'inactif',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS species_profiles (
      id UUID PRIMARY KEY,
      owner_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS incubation_cycles (
      id UUID PRIMARY KEY,
      incubator_id TEXT NOT NULL REFERENCES incubators(id) ON DELETE CASCADE,
      profile_id UUID NOT NULL REFERENCES species_profiles(id),
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped', 'cancelled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_cycle_per_incubator
      ON incubation_cycles (incubator_id) WHERE status = 'active';
    CREATE TABLE IF NOT EXISTS telemetry_readings (
      id BIGSERIAL PRIMARY KEY,
      incubator_id TEXT NOT NULL REFERENCES incubators(id) ON DELETE CASCADE,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      payload JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS telemetry_readings_recent
      ON telemetry_readings (incubator_id, recorded_at DESC);
    CREATE TABLE IF NOT EXISTS incubator_latest_readings (
      incubator_id TEXT PRIMARY KEY REFERENCES incubators(id) ON DELETE CASCADE,
      recorded_at TIMESTAMPTZ NOT NULL,
      payload JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS device_commands (
      id UUID PRIMARY KEY,
      incubator_id TEXT NOT NULL REFERENCES incubators(id) ON DELETE CASCADE,
      actuator TEXT NOT NULL,
      action TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'delivered', 'acknowledged', 'failed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      acknowledged_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS device_commands_pending
      ON device_commands (incubator_id, status, created_at);
    CREATE TABLE IF NOT EXISTS incubator_alarms (
      id UUID PRIMARY KEY,
      incubator_id TEXT NOT NULL REFERENCES incubators(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved')),
      triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_alarm_per_code
      ON incubator_alarms (incubator_id, code) WHERE status = 'active';
    CREATE TABLE IF NOT EXISTS turning_schedules (
      id UUID PRIMARY KEY,
      incubator_id TEXT NOT NULL REFERENCES incubators(id) ON DELETE CASCADE,
      scheduled_at TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'queued', 'completed', 'cancelled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS incubator_settings (
      incubator_id TEXT PRIMARY KEY REFERENCES incubators(id) ON DELETE CASCADE,
      settings JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS incubator_events (
      id UUID PRIMARY KEY,
      incubator_id TEXT NOT NULL REFERENCES incubators(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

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
