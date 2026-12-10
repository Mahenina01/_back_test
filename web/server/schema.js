// Schéma PostgreSQL et migrations versionnées.
import { DEFAULT_PROFILES_MIGRATION, PROFILE_TURN_INTERVAL_MIGRATION } from './defaultProfiles.js';

// BASE_SCHEMA est idempotent (bases créées avant le versionnement) ; chaque
// migration n'est appliquée qu'une fois, sous verrou consultatif, ce qui évite
// les verrous DDL à chaque démarrage à froid d'une fonction Vercel.

export const BASE_SCHEMA = `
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
        CHECK (status IN ('pending', 'delivered', 'acknowledged', 'failed', 'expired')),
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

    -- Migrations idempotentes des bases déjà créées.
    ALTER TABLE device_commands ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
    ALTER TABLE device_commands ADD COLUMN IF NOT EXISTS delivery_count INTEGER NOT NULL DEFAULT 0;
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conname = 'device_commands_status_check'
           AND pg_get_constraintdef(oid) LIKE '%expired%'
      ) THEN
        ALTER TABLE device_commands DROP CONSTRAINT IF EXISTS device_commands_status_check;
        ALTER TABLE device_commands ADD CONSTRAINT device_commands_status_check
          CHECK (status IN ('pending', 'delivered', 'acknowledged', 'failed', 'expired'));
      END IF;
    END $$;
`;

export const MIGRATIONS = [
  { version: 2, name: 'devices-multitenant-journal', sql: `
-- ===== v2 : modules ESP (MASTER/SLAVE), isolation multi-tenant, journal horodaté =====

CREATE OR REPLACE FUNCTION app_current_user() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- Identité matérielle de chaque module ESP32 (adresse MAC, 12 hex majuscules).
CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY,
  owner_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  hardware_id TEXT NOT NULL UNIQUE CHECK (hardware_id ~ '^[0-9A-F]{12}$'),
  role TEXT NOT NULL CHECK (role IN ('master', 'slave')),
  gateway_id UUID REFERENCES devices(id) ON DELETE CASCADE,
  incubator_id TEXT UNIQUE REFERENCES incubators(id) ON DELETE SET NULL,
  name TEXT,
  fw_version TEXT,
  link_online BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT devices_master_has_no_gateway CHECK ((role = 'master') = (gateway_id IS NULL))
);
CREATE INDEX IF NOT EXISTS devices_owner ON devices (owner_user_id);
CREATE INDEX IF NOT EXISTS devices_gateway ON devices (gateway_id);

-- Secrets des MASTER. Table hors RLS : lue uniquement pour authentifier une
-- passerelle, avant de connaître son propriétaire. Seul un hash est stocké.
CREATE TABLE IF NOT EXISTS device_credentials (
  device_id UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  hardware_id TEXT NOT NULL UNIQUE,
  owner_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS activée mais NON forcée : le rôle propriétaire (connexion) peut lire la
-- table pour authentifier une passerelle ; le rôle locataire n'y voit que ses lignes.
ALTER TABLE device_credentials ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON device_credentials;
CREATE POLICY tenant_isolation ON device_credentials
  USING (owner_user_id = app_current_user()) WITH CHECK (owner_user_id = app_current_user());

-- Un module, sa passerelle et sa couveuse appartiennent toujours au même compte.
CREATE OR REPLACE FUNCTION devices_check_same_owner() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.gateway_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM devices g
     WHERE g.id = NEW.gateway_id AND g.owner_user_id = NEW.owner_user_id AND g.role = 'master'
  ) THEN
    RAISE EXCEPTION 'gateway of another account or not a master' USING ERRCODE = '42501';
  END IF;
  IF NEW.incubator_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM incubators i
     WHERE i.id = NEW.incubator_id AND i.owner_user_id = NEW.owner_user_id
  ) THEN
    RAISE EXCEPTION 'incubator of another account' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS devices_same_owner ON devices;
CREATE TRIGGER devices_same_owner BEFORE INSERT OR UPDATE ON devices
  FOR EACH ROW EXECUTE FUNCTION devices_check_same_owner();

-- Journal : chaque mesure garde son module d'origine et son horodatage de mesure.
ALTER TABLE telemetry_readings ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES devices(id) ON DELETE SET NULL;
ALTER TABLE telemetry_readings ADD COLUMN IF NOT EXISTS journal_id BIGINT;
ALTER TABLE telemetry_readings ADD COLUMN IF NOT EXISTS record_seq BIGINT;
ALTER TABLE telemetry_readings ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS telemetry_readings_dedup
  ON telemetry_readings (device_id, journal_id, record_seq)
  WHERE record_seq IS NOT NULL;
ALTER TABLE incubator_latest_readings ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES devices(id) ON DELETE SET NULL;

-- Commandes : module cible figé à la création + états détaillés.
ALTER TABLE device_commands ADD COLUMN IF NOT EXISTS target_device_id UUID REFERENCES devices(id) ON DELETE SET NULL;
ALTER TABLE device_commands ADD COLUMN IF NOT EXISTS status_detail TEXT;
ALTER TABLE device_commands ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE device_commands DROP CONSTRAINT IF EXISTS device_commands_status_check;
ALTER TABLE device_commands ADD CONSTRAINT device_commands_status_check
  CHECK (status IN ('pending', 'delivered', 'received', 'executing',
                    'acknowledged', 'failed', 'expired'));
CREATE INDEX IF NOT EXISTS device_commands_target ON device_commands (target_device_id, status);

-- ----- Row Level Security -----
-- Le locataire courant est fourni par transaction : set_config('app.user_id', ..., true).
-- Sans contexte, aucune ligne n'est visible (refus par défaut).

DO $$
DECLARE
  owner_tables text[] := ARRAY['incubators', 'species_profiles', 'devices'];
  child_tables text[] := ARRAY['incubation_cycles', 'telemetry_readings', 'incubator_latest_readings',
    'device_commands', 'incubator_alarms', 'turning_schedules', 'incubator_settings', 'incubator_events'];
  t text;
BEGIN
  FOREACH t IN ARRAY owner_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (owner_user_id = app_current_user()) '
                   'WITH CHECK (owner_user_id = app_current_user())', t);
  END LOOP;
  FOREACH t IN ARRAY child_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    -- incubators est lui-même filtré par RLS : la sous-requête ne voit que
    -- les couveuses du locataire courant.
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (incubator_id IN (SELECT id FROM incubators)) '
                   'WITH CHECK (incubator_id IN (SELECT id FROM incubators))', t);
  END LOOP;
END $$;

-- Vue « une ligne = une grandeur mesurée » (propriétaire, couveuse, module, date, type, valeur).
CREATE OR REPLACE VIEW telemetry_measurements WITH (security_invoker = true) AS
  SELECT t.id AS reading_id, i.owner_user_id, t.incubator_id, t.device_id, d.hardware_id,
         t.recorded_at AS measured_at, m.key AS measure_type, m.value AS measure_value
    FROM telemetry_readings t
    JOIN incubators i ON i.id = t.incubator_id
    LEFT JOIN devices d ON d.id = t.device_id
    CROSS JOIN LATERAL jsonb_each(t.payload) AS m(key, value)
   WHERE jsonb_typeof(m.value) IN ('number', 'boolean');

-- Rôle sans BYPASSRLS endossé à chaque requête (SET LOCAL ROLE) : la RLS
-- s'applique même si le rôle de connexion la contourne (superuser, Neon...).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'couveuse_tenant') THEN
    CREATE ROLE couveuse_tenant NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT couveuse_tenant TO %I', current_user);
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'couveuse_tenant non créé (droits insuffisants) : RLS appliquée via FORCE uniquement';
END $$;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'couveuse_tenant') THEN
    GRANT USAGE ON SCHEMA public TO couveuse_tenant;
    GRANT SELECT, INSERT, UPDATE, DELETE ON incubators, species_profiles, devices,
      incubation_cycles, telemetry_readings, incubator_latest_readings, device_commands,
      incubator_alarms, turning_schedules, incubator_settings, incubator_events TO couveuse_tenant;
    GRANT SELECT ON telemetry_measurements TO couveuse_tenant;
    GRANT SELECT, INSERT, UPDATE, DELETE ON device_credentials TO couveuse_tenant;
    GRANT SELECT (id, name, email, role) ON app_users TO couveuse_tenant;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO couveuse_tenant;
    GRANT EXECUTE ON FUNCTION app_current_user() TO couveuse_tenant;
  END IF;
END $$;
` },
  { version: 3, name: 'devices-logical-id', sql: `
-- ===== v3 : identifiant logique des couveuses (CLOUD_INCUBATOR_ID) =====
-- Une couveuse est identifiée par son CLOUD_INCUBATOR_ID (= incubators.id).
-- La MAC (hardware_id) n'est qu'une adresse interne : un MASTER s'enregistre
-- par sa couveuse et son adresse est relevée au premier contact.
ALTER TABLE devices ALTER COLUMN hardware_id DROP NOT NULL;
ALTER TABLE device_credentials ALTER COLUMN hardware_id DROP NOT NULL;
-- Un MASTER en attente (sans adresse) dont la couveuse est supprimée est
-- retiré avec elle (voir incubatorRoutes DELETE).
-- Authentification par la clé seule (256 bits aléatoires) : index unique.
CREATE UNIQUE INDEX IF NOT EXISTS device_credentials_key_hash ON device_credentials (key_hash);
` },
  { version: 4, name: 'unclaimed-gateways', sql: `
-- ===== v4 : couveuses en ligne en attente d'un propriétaire =====
-- Un MASTER crée lui-même sa clé (aléatoire, gardée par la couveuse) et se
-- présente au serveur avec son numéro (CLOUD_INCUBATOR_ID). Tant qu'aucun
-- compte ne l'a ajoutée, il attend ici. Le premier compte qui saisit son
-- numéro en devient propriétaire (POST /devices/claim) ; ses SLAVES suivent.
-- Table hors RLS, jamais accessible au rôle locataire : un numéro en attente
-- est un secret (le connaître permet d'ajouter la couveuse).
CREATE TABLE IF NOT EXISTS unclaimed_gateways (
  incubator_id TEXT PRIMARY KEY
    CHECK (incubator_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  hardware_id TEXT NOT NULL CHECK (hardware_id ~ '^[0-9A-F]{12}$'),
  key_hash TEXT NOT NULL UNIQUE,
  name TEXT,
  fw_version TEXT,
  node_ids TEXT[] NOT NULL DEFAULT '{}',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS unclaimed_gateways_nodes ON unclaimed_gateways USING GIN (node_ids);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'couveuse_tenant') THEN
    REVOKE ALL ON unclaimed_gateways FROM couveuse_tenant;
  END IF;
END $$;
` },
  { version: 5, name: 'short-couveuse-number', sql: `
-- ===== v5 : numéro court des couveuses =====
-- Le numéro saisi pour ajouter une couveuse est « INCUB-XXXXXX », la fin de
-- l'adresse de sa carte. Adresses des SLAVES d'un MASTER en attente, pour
-- pouvoir l'ajouter aussi avec le numéro d'un de ses SLAVES.
ALTER TABLE unclaimed_gateways ADD COLUMN IF NOT EXISTS node_hws TEXT[] NOT NULL DEFAULT '{}';
` },
  // Profils d'incubation par défaut (Poule, Canard...) pour les comptes existants.
  { version: 6, name: 'default-species-profiles', sql: DEFAULT_PROFILES_MIGRATION },
  // Intervalle de retournement propre à chaque profil (1 h si absent).
  { version: 7, name: 'profile-turn-interval', sql: PROFILE_TURN_INTERVAL_MIGRATION },
];
