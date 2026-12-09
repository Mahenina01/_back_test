// Contrat firmware <-> API : le corps EXACT construit par le MASTER
// (firmware/src/core/sync_json.cpp, généré par firmware/host_tests/run.sh dans fixtures/) est
// soumis au vrai endpoint /gateway/sync sur PostgreSQL.
//   ../firmware/host_tests/run.sh && TEST_DATABASE_URL=... npx vitest run server/firmware-contract.test.js
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const fixtureDir = fileURLToPath(new URL('./fixtures/', import.meta.url));
const hasFixture = existsSync(`${fixtureDir}firmware-sync-body.json`);
const describeDb = DATABASE_URL && hasFixture ? describe : describe.skip;

let handler;
let withTenant;

async function call(method, path, { body, token, headers = {} } = {}) {
  const allHeaders = { ...headers };
  if (token) allHeaders.authorization = `Bearer ${token}`;
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(payload = '') { this.body = payload; },
  };
  await handler({ method, url: `/api?path=${path}`, headers: allHeaders, body }, response);
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

describeDb('contrat firmware MASTER -> /gateway/sync (PostgreSQL réel)', () => {
  const raw = hasFixture ? readFileSync(`${fixtureDir}firmware-sync-body.json`, 'utf8') : '{}';
  const meta = hasFixture ? JSON.parse(readFileSync(`${fixtureDir}firmware-sync-meta.json`, 'utf8')) : {};
  let token;
  let userId;
  let key;
  const incubators = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = DATABASE_URL;
    process.env.JWT_SECRET = 'integration-test-secret-with-32-characters!';
    ({ default: handler } = await import('../api/index.js'));
    let query;
    ({ query, withTenant } = await import('./db.js'));
    await query('SELECT 1');
    await query('DELETE FROM devices WHERE hardware_id = ANY($1)', [[meta.master, ...meta.slaves]]);
    const email = `contrat-${Date.now()}@example.com`;
    await call('POST', 'auth/register', { body: { full_name: 'Contrat Firmware', email, password: 'password-123' } });
    const login = await call('POST', 'auth/login', { body: { email, password: 'password-123' } });
    token = login.body.access_token;
    userId = login.body.user.id;
    // Identifiants CLOUD_INCUBATOR_ID portés par les modules (fixture firmware).
    await query('DELETE FROM incubators WHERE id = ANY($1)', [Object.values(meta.ids)]);
    incubators.push(meta.ids[meta.master], ...meta.slaves.map((hw) => meta.ids[hw]));
    // Activation Cloud du MASTER par son identifiant relevé localement : la
    // couveuse est créée, aucune adresse MAC n'est saisie.
    const registered = await call('POST', 'devices', {
      token, body: { incubator_id: meta.ids[meta.master], name: 'Maître' },
    });
    expect(registered.status).toBe(201);
    key = registered.body.device_key;
  });

  const sync = (body) => call('POST', 'gateway/sync', {
    headers: { 'x-device-id': meta.master, 'x-device-key': key }, body,
  });

  it('le corps produit par le firmware est du JSON valide et accepté tel quel', async () => {
    const body = JSON.parse(raw);
    expect(body.nodes.map((node) => node.hw)).toEqual([meta.master, ...meta.slaves]);
    expect(body.records).toHaveLength(meta.records);

    // 1er contact : chaque SLAVE est rattaché à la couveuse de son identifiant
    // (créée automatiquement dans le compte).
    expect(body.nodes.map((node) => node.id)).toEqual(incubators);
    const first = await sync({ nodes: body.nodes });
    expect(first.status).toBe(200);
    expect(first.body.rejected_nodes).toEqual([]);
    const devices = (await call('GET', 'devices', { token })).body;
    for (let index = 0; index < meta.slaves.length; index += 1) {
      const device = devices.find((item) => item.hardware_id === meta.slaves[index]);
      expect(device).toMatchObject({ role: 'slave', incubator_id: incubators[index + 1] });
    }
    // Commandes que le MASTER a traitées (identifiants fixés dans la fixture).
    for (const command of meta.commands) {
      const target = devices.find((item) => item.hardware_id === command.hw);
      const incubator = incubators[meta.slaves.indexOf(command.hw) + 1];
      await withTenant(userId, (db) => db.query(
        `INSERT INTO device_commands (id, incubator_id, actuator, action, status, target_device_id,
                                      delivered_at, delivery_count)
         VALUES ($1, $2, $3, $4, 'delivered', $5, NOW(), 1)`,
        [command.id, incubator, command.actuator, command.action, target.id],
      ));
    }

    const response = await sync(body);
    expect(response.status).toBe(200);
    expect(response.body.records_ack).toBe(meta.records);
    expect(response.body.records).toEqual({
      stored: meta.records, duplicate: 0, unassigned: 0, invalid: 0, unknown_device: 0,
    });
    expect(response.body.invalid_live).toBe(0);
    expect(response.body.updates_applied).toBe(meta.commands.length);
    expect(response.body.rejected_nodes).toEqual([]);

    // Renvoi identique (réponse perdue côté MASTER) : aucun doublon.
    const replay = await sync(body);
    expect(replay.body.records).toMatchObject({ stored: 0, duplicate: meta.records });
  });

  it('chaque mesure est stockée avec son module, son journal et son horodatage', async () => {
    const rows = await withTenant(userId, (db) => db.query(
      `SELECT m.hardware_id, t.journal_id, t.record_seq, t.payload, t.incubator_id
         FROM telemetry_readings t JOIN devices m ON m.id = t.device_id
        ORDER BY m.hardware_id, t.record_seq`,
    ));
    expect(rows.rows).toHaveLength(meta.records);
    const bySource = (hw) => rows.rows.filter((row) => row.hardware_id === hw);
    expect(bySource(meta.master).length).toBeGreaterThan(0);
    for (const [index, hw] of meta.slaves.entries()) {
      expect(bySource(hw).every((row) => row.incubator_id === incubators[index + 1])).toBe(true);
    }
    // Sonde en défaut : null, jamais 0 °C.
    const faults = rows.rows.filter((row) => row.payload.sensor_fault);
    expect(faults.length).toBeGreaterThan(0);
    expect(faults.every((row) => row.payload.temperature === null && row.payload.humidity === null)).toBe(true);
    // Mesure enregistrée avant la réception de l'heure : signalée estimée.
    expect(rows.rows.some((row) => row.payload.time_estimated === true)).toBe(true);
    const normal = rows.rows.find((row) => !row.payload.sensor_fault);
    expect(normal.payload).toMatchObject({ temperature: 37.6, humidity: 55, heater_on: true, turn_auto: true });
    expect(normal.payload.ignored_fields).toBeUndefined();
  });

  it('état temps réel et états de commande remontés correctement', async () => {
    const master = await call('GET', `incubators/${incubators[0]}/telemetry/live`, { token });
    expect(master.body).toMatchObject({ link: 'online' });
    expect(master.body.latest_reading).toMatchObject({ temperature: 37.6, target_temperature: 37.8 });
    const slaveA = await call('GET', `incubators/${incubators[1]}/telemetry/live`, { token });
    expect(slaveA.body).toMatchObject({ link: 'online' });
    // B était injoignable : signalé hors ligne, pas de mesure « fraîche » inventée.
    const slaveB = await call('GET', `incubators/${incubators[2]}/telemetry/live`, { token });
    expect(slaveB.body.link).toBe('module_offline');

    for (const command of meta.commands) {
      const incubator = incubators[meta.slaves.indexOf(command.hw) + 1];
      const state = await call('GET', `incubators/${incubator}/commands/${command.id}`, { token });
      expect(state.body.status).toBe(command.expect);
      if (command.expect === 'failed') expect(state.body.status_detail).toBe('Commande non prise en charge');
    }
  });
});

// Couveuse encore sans compte : le même corps (autres cartes et numéros, ceux
// de la fixture étant déjà pris ci-dessus) la fait attendre, sans rien
// enregistrer ; ajoutée par le numéro d'un de ses SLAVES, elle transmet tout.
describeDb('contrat firmware : couveuse sans compte puis ajoutée par son numéro', () => {
  it('attente, ajout par numéro, puis journal accepté tel quel', async () => {
    if (!handler) {
      process.env.DATABASE_URL = DATABASE_URL;
      process.env.JWT_SECRET = 'integration-test-secret-with-32-characters!';
      ({ default: handler } = await import('../api/index.js'));
    }
    const meta = JSON.parse(readFileSync(`${fixtureDir}firmware-sync-meta.json`, 'utf8'));
    const swaps = new Map();
    [meta.master, ...meta.slaves].forEach((hw, index) => swaps.set(hw, `30AEA4F0${String(index).padStart(4, '0')}`));
    Object.values(meta.ids).forEach((id) => swaps.set(id, randomUUID()));
    let text = readFileSync(`${fixtureDir}firmware-sync-body.json`, 'utf8');
    for (const [from, to] of swaps) text = text.split(from).join(to);
    const body = JSON.parse(text);
    const headers = {
      'x-device-id': swaps.get(meta.master),
      'x-device-key': randomBytes(32).toString('hex'),
      'x-incubator-id': swaps.get(meta.ids[meta.master]),
      'x-real-ip': '203.0.113.9',
    };

    const waiting = await call('POST', 'gateway/sync', { headers, body });
    expect(waiting.status).toBe(200);
    expect(waiting.body).toMatchObject({ claimed: false, records_ack: 0, commands: [] });

    const email = `contrat-ajout-${Date.now()}@example.com`;
    const ip = { 'x-real-ip': '203.0.113.10' };  // limite de débit des comptes : adresse propre à ce test
    await call('POST', 'auth/register', { headers: ip, body: { full_name: 'Contrat Ajout', email, password: 'password-123' } });
    const owner = (await call('POST', 'auth/login', { headers: ip, body: { email, password: 'password-123' } })).body.access_token;
    const added = await call('POST', 'devices/claim', {
      token: owner, headers: { 'x-real-ip': '203.0.113.9' }, body: { number: swaps.get(meta.ids[meta.slaves[0]]) },
    });
    expect(added.status).toBe(201);
    expect(added.body.incubator.id).toBe(swaps.get(meta.ids[meta.master]));
    expect(added.body.slaves).toBe(meta.slaves.length);

    const synced = await call('POST', 'gateway/sync', { headers, body });
    expect(synced.status).toBe(200);
    expect(synced.body).toMatchObject({ claimed: true, records_ack: meta.records, rejected_nodes: [] });
    expect(synced.body.records.stored).toBe(meta.records);
  });
});
