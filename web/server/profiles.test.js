// Profils d'incubation par défaut (PostgreSQL réel, RLS appliquée) :
//   TEST_DATABASE_URL=postgres://user@127.0.0.1:5432/couveuse_test npx vitest run server/profiles.test.js
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_PROFILES, DEFAULT_PROFILES_MIGRATION } from './defaultProfiles.js';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const NAMES = DEFAULT_PROFILES.map((profile) => profile.name);

let handler;
let query;
let withTenant;

async function call(method, path, { body, token } = {}) {
  const headers = { 'x-real-ip': `198.51.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}` };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(payload = '') { this.body = payload; },
  };
  await handler({ method, url: `/api?path=${path}`, headers, body }, response);
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

let counter = 0;
async function createUser() {
  counter += 1;
  const email = `profiles-${counter}-${Date.now()}@example.com`;
  const registered = await call('POST', 'auth/register', { body: { full_name: 'Éleveur', email, password: 'password-123' } });
  expect(registered.status).toBe(201);
  const login = await call('POST', 'auth/login', { body: { email, password: 'password-123' } });
  return { token: login.body.access_token, id: login.body.user.id };
}

describe('profils par défaut', () => {
  it('Poule, Canard, Canard de Barbarie, Caille, Pintade, Dinde, Oie', () => {
    expect(NAMES).toEqual(['Poule', 'Canard', 'Canard de Barbarie', 'Caille', 'Pintade', 'Dinde', 'Oie']);
    const poule = DEFAULT_PROFILES[0];
    expect(poule).toMatchObject({
      duration_days: 21, temp_min: 37.5, temp_max: 37.8, humidity_phase1_min: 45, humidity_phase1_max: 55,
      humidity_phase2_min: 65, humidity_phase2_max: 75, turning_stop_day: 18,
    });
    for (const profile of DEFAULT_PROFILES) {
      expect(profile.turning_days).toEqual(Array.from({ length: profile.turning_stop_day }, (_, index) => index + 1));
      expect(profile.turning_stop_day).toBeLessThan(profile.duration_days);
    }
  });
});

describeDb('profils par défaut (PostgreSQL réel)', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = DATABASE_URL;
    process.env.JWT_SECRET = 'integration-test-secret-with-32-characters!';
    ({ default: handler } = await import('../api/index.js'));
    ({ query, withTenant } = await import('./db.js'));
    await query('SELECT 1');
    await query('DELETE FROM auth_rate_limits');
  });

  it('un nouveau compte les reçoit, valides et modifiables ; supprimés, ils ne reviennent pas', async () => {
    const user = await createUser();
    const profiles = (await call('GET', 'species-profiles', { token: user.token })).body;
    expect(profiles.map((profile) => profile.name)).toEqual(NAMES);
    // Chacun passe la validation des profils (même règles qu'une saisie).
    for (const profile of profiles) {
      const { id, ...payload } = profile;
      expect((await call('PUT', `species-profiles/${id}`, { token: user.token, body: payload })).status).toBe(200);
    }
    const poule = profiles.find((profile) => profile.name === 'Poule');
    expect((await call('DELETE', `species-profiles/${poule.id}`, { token: user.token })).status).toBe(204);
    const after = (await call('GET', 'species-profiles', { token: user.token })).body.map((profile) => profile.name);
    expect(after).toEqual(NAMES.filter((name) => name !== 'Poule'));
  });

  it('comptes existants : ajoutés une fois, sans doubler un profil du même nom', async () => {
    const userId = randomUUID();
    await query("INSERT INTO app_users (id, name, email, password_hash) VALUES ($1, 'Ancien', $2, 'x')",
      [userId, `old-${userId}@example.com`]);
    const own = { ...DEFAULT_PROFILES[0], name: 'poule', temp_min: 37.2 };
    await withTenant(userId, (db) => db.query(
      'INSERT INTO species_profiles (id, owner_user_id, payload) VALUES ($1, $2, $3)', [randomUUID(), userId, own]));

    await query(DEFAULT_PROFILES_MIGRATION);
    await query(DEFAULT_PROFILES_MIGRATION);
    const rows = (await withTenant(userId, (db) => db.query(
      'SELECT payload FROM species_profiles WHERE owner_user_id = $1 ORDER BY created_at', [userId]))).rows;
    expect(rows).toHaveLength(NAMES.length);
    expect(rows[0].payload).toMatchObject({ name: 'poule', temp_min: 37.2 });  // le sien est gardé
    expect(rows.map((row) => row.payload.name)).toEqual(['poule', ...NAMES.slice(1)]);
  });
});
