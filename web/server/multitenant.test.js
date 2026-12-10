// Tests d'intégration : architecture MASTER/SLAVE multi-utilisateurs.
// Ils utilisent une base PostgreSQL jetable (la RLS y est réellement appliquée) :
//   TEST_DATABASE_URL=postgres://user@127.0.0.1:5432/couveuse_test npx vitest run
// Sans cette variable, ils sont ignorés.
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

let handler;
let query;
let withTenant;

function createResponse() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(body = '') { this.body = body; },
  };
}

async function call(method, path, { body, token, headers = {} } = {}) {
  const allHeaders = { ...headers };
  if (token) allHeaders.authorization = `Bearer ${token}`;
  const response = createResponse();
  await handler({ method, url: `/api?path=${path}`, headers: allHeaders, body }, response);
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

// Manipulations de test (vieillissement des données) faites DANS le contexte
// du compte concerné : hors contexte, la RLS forcée les rendrait sans effet.
function asTenant(account, text, values = []) {
  return withTenant(account.user.id, (db) => db.query(text, values));
}

let userCounter = 0;
async function createUser(label) {
  userCounter += 1;
  const email = `${label}-${userCounter}-${Date.now()}@example.com`;
  await call('POST', 'auth/register', { body: { full_name: `Utilisateur ${label}`, email, password: 'password-123' } });
  const login = await call('POST', 'auth/login', { body: { email, password: 'password-123' } });
  return { token: login.body.access_token, id: login.body.user.id };
}

let macCounter = 0x100;
function newMac() {
  macCounter += 1;
  return `24D7EB${macCounter.toString(16).toUpperCase().padStart(6, '0')}`;
}

// Mesure telle qu'envoyée par src/gateway_link.cpp.
function reading(overrides = {}) {
  return {
    temperature: 37.6, humidity: 55.2, heating_pwm: 40, sensor_fault: false,
    target_temperature: 37.8, target_humidity: 55, heater_on: true, mixing_fan_on: false,
    humidifier_on: false, turn_auto: true, turn_interval_h: 3, next_turn_s: 1200,
    fw_version: '0.4.0', ...overrides,
  };
}

// Simule un MASTER : sa clé, ses modules, son journal.
function gateway(hw, key) {
  const headers = { 'x-device-id': hw, 'x-device-key': key };
  return {
    hw,
    sync: (body = {}) => call('POST', 'gateway/sync', {
      headers, body: { fw_version: '0.4.0', nodes: [], records: [], updates: [], ...body },
    }),
  };
}

async function setupAccount(label, slaveCount) {
  const user = await createUser(label);
  const incubators = [];
  for (let index = 0; index <= slaveCount; index += 1) {
    const created = await call('POST', 'incubators', { token: user.token, body: { name: `${label}${index + 1}` } });
    incubators.push(created.body.id);
  }
  const masterHw = newMac();
  // Activation Cloud par la couveuse MASTER (CLOUD_INCUBATOR_ID), sans MAC.
  const registered = await call('POST', 'devices', {
    token: user.token, body: { name: `${label}1`, incubator_id: incubators[0] },
  });
  expect(registered.status).toBe(201);
  expect(registered.body.device).toMatchObject({ hardware_id: null, awaiting_first_contact: true, has_key: true });
  const gw = gateway(masterHw, registered.body.device_key);
  const slaves = Array.from({ length: slaveCount }, () => newMac());
  const ids = { [masterHw]: incubators[0] };
  slaves.forEach((hw, index) => { ids[hw] = incubators[index + 1]; });
  // Premier contact : le MASTER annonce ses SLAVES avec leur CLOUD_INCUBATOR_ID ;
  // chacun est rattaché automatiquement à sa couveuse.
  const first = await gw.sync({
    nodes: [{ hw: masterHw, id: incubators[0], role: 'master', online: true, last_seen_s: 0 },
      ...slaves.map((hw) => ({ hw, id: ids[hw], role: 'slave', online: true, last_seen_s: 1 }))],
  });
  expect(first.status).toBe(200);
  expect(first.body.rejected_nodes).toEqual([]);
  const devices = (await call('GET', 'devices', { token: user.token })).body;
  expect(devices.find((item) => item.role === 'master')).toMatchObject({ hardware_id: masterHw, incubator_id: incubators[0] });
  for (let index = 0; index < slaves.length; index += 1) {
    const device = devices.find((item) => item.hardware_id === slaves[index]);
    expect(device).toMatchObject({ role: 'slave', incubator_id: incubators[index + 1] });
  }
  return { user, incubators, gw, masterHw, slaves, ids };
}

function liveNodes(account, overrides = {}) {
  return [
    { hw: account.masterHw, id: account.ids[account.masterHw], role: 'master', online: true, last_seen_s: 0, live: reading() },
    ...account.slaves.map((hw, index) => ({
      hw, id: account.ids[hw], role: 'slave', online: true, last_seen_s: 1,
      live: reading({ temperature: 37 + index / 10 }), ...(overrides[hw] ?? {}),
    })),
  ];
}

describeDb('architecture MASTER/SLAVE multi-utilisateurs (PostgreSQL réel)', () => {
  let A; // 1 MASTER + 3 SLAVES
  let B; // 1 MASTER + 1 SLAVE
  let C; // 1 MASTER seul

  beforeAll(async () => {
    process.env.DATABASE_URL = DATABASE_URL;
    process.env.JWT_SECRET = 'integration-test-secret-with-32-characters!';
    ({ default: handler } = await import('../api/index.js'));
    ({ query, withTenant } = await import('./db.js'));
    await query('SELECT 1');
    await query('TRUNCATE app_users, auth_rate_limits CASCADE');
    [A, B, C] = [await setupAccount('A', 3), await setupAccount('B', 1), await setupAccount('C', 0)];
  });

  it('applique réellement la RLS (rôle locataire sans BYPASSRLS)', async () => {
    const health = await call('GET', 'health');
    expect(health.body).toEqual({ status: 'ok', rls: 'enforced' });
    // Même une requête SANS filtre ne voit que les lignes du compte courant.
    const seenByB = await withTenant(B.user.id, (db) => db.query('SELECT id FROM incubators'));
    expect(seenByB.rows.map((row) => row.id).sort()).toEqual([...B.incubators].sort());
    const devicesSeenByB = await withTenant(B.user.id, (db) => db.query('SELECT hardware_id FROM devices'));
    expect(devicesSeenByB.rows).toHaveLength(2);
    // Sans contexte locataire : rien.
    const none = await withTenant('00000000-0000-0000-0000-000000000000', (db) => db.query('SELECT id FROM incubators'));
    expect(none.rows).toHaveLength(0);
  });

  it('un utilisateur avec une seule couveuse (MASTER seul)', async () => {
    const sync = await C.gw.sync({ nodes: liveNodes(C) });
    expect(sync.status).toBe(200);
    const live = await call('GET', `incubators/${C.incubators[0]}/telemetry/live`, { token: C.user.token });
    expect(live.body).toMatchObject({ status: 'online', link: 'online' });
    expect(live.body.device).toMatchObject({ hardware_id: C.masterHw, role: 'master' });
  });

  it('un utilisateur avec plusieurs couveuses : chaque mesure garde son module d’origine', async () => {
    const sync = await A.gw.sync({ nodes: liveNodes(A) });
    expect(sync.status).toBe(200);
    for (let index = 0; index < A.slaves.length; index += 1) {
      const live = await call('GET', `incubators/${A.incubators[index + 1]}/telemetry/live`, { token: A.user.token });
      expect(live.body.latest_reading.temperature).toBeCloseTo(37 + index / 10);
      expect(live.body.device).toMatchObject({ hardware_id: A.slaves[index], role: 'slave', gateway_hardware_id: A.masterHw });
      expect(live.body.link).toBe('online');
    }
    const view = await withTenant(A.user.id, (db) => db.query(
      `SELECT DISTINCT owner_user_id, hardware_id FROM telemetry_measurements`,
    ));
    expect(view.rows.every((row) => row.owner_user_id === A.user.id)).toBe(true);
  });

  it('plusieurs utilisateurs et plusieurs MASTER simultanés restent isolés', async () => {
    const responses = await Promise.all([
      A.gw.sync({ nodes: liveNodes(A) }),
      B.gw.sync({ nodes: liveNodes(B) }),
      C.gw.sync({ nodes: liveNodes(C) }),
      call('GET', 'incubators', { token: A.user.token }),
      call('GET', 'incubators', { token: B.user.token }),
      call('GET', 'devices', { token: C.user.token }),
    ]);
    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(responses[3].body.map((item) => item.id).sort()).toEqual([...A.incubators].sort());
    expect(responses[4].body.map((item) => item.id).sort()).toEqual([...B.incubators].sort());
    expect(responses[5].body.map((device) => device.hardware_id)).toEqual([C.masterHw]);
  });

  it('vue d’ensemble du compte : mesures, alarmes et activité limitées au propriétaire', async () => {
    await A.gw.sync({ nodes: liveNodes(A, { [A.slaves[0]]: { live: reading({ temperature: 39.6, temp_high_alarm: true }) } }) });
    await B.gw.sync({ nodes: liveNodes(B) });
    const list = (await call('GET', 'incubators', { token: A.user.token })).body;
    const hot = list.find((item) => item.id === A.incubators[1]);
    expect(hot.latest).toMatchObject({ temperature: 39.6, sensor_fault: false });
    expect(hot.latest.recorded_at).toBeTruthy();
    expect(hot).toMatchObject({ device_role: 'slave', gateway_hardware_id: A.masterHw, active_alarms: 1 });
    expect(list.find((item) => item.id === A.incubators[0])).toMatchObject({ device_role: 'master', gateway_hardware_id: null });
    // Une couveuse sans module ni mesure ne reçoit aucune valeur inventée.
    const empty = await call('POST', 'incubators', { token: A.user.token, body: { name: 'Sans module' } });
    const bare = (await call('GET', 'incubators', { token: A.user.token })).body.find((item) => item.id === empty.body.id);
    expect(bare).toMatchObject({ latest: null, link: 'no_device', active_alarms: 0, cycle: null });
    await call('DELETE', `incubators/${empty.body.id}`, { token: A.user.token });

    const alarmsA = (await call('GET', 'alarms', { token: A.user.token })).body;
    expect(alarmsA.some((alarm) => alarm.incubator_id === A.incubators[1] && alarm.status === 'active')).toBe(true);
    expect(alarmsA.every((alarm) => A.incubators.includes(alarm.incubator_id))).toBe(true);
    const alarmsB = (await call('GET', 'alarms', { token: B.user.token })).body;
    expect(alarmsB.every((alarm) => B.incubators.includes(alarm.incubator_id))).toBe(true);
    expect(alarmsB.some((alarm) => A.incubators.includes(alarm.incubator_id))).toBe(false);
    const eventsB = (await call('GET', 'events', { token: B.user.token })).body;
    expect(eventsB.length).toBeGreaterThan(0);
    expect(eventsB.every((event) => B.incubators.includes(event.incubator_id))).toBe(true);
    expect((await call('GET', 'alarms')).status).toBe(401);
    await A.gw.sync({ nodes: liveNodes(A) });
  });

  it('refuse toute lecture ou commande sur les données d’un autre utilisateur', async () => {
    const target = A.incubators[1];
    for (const path of [`incubators/${target}`, `incubators/${target}/telemetry/live`,
      `incubators/${target}/telemetry/history`, `incubators/${target}/alarms`,
      `incubators/${target}/cycle`, `incubators/${target}/settings/events`]) {
      expect((await call('GET', path, { token: B.user.token })).status).toBe(404);
    }
    expect((await call('POST', `incubators/${target}/commands`, {
      token: B.user.token, body: { actuator: 'debug_led', action: 'on' },
    })).status).toBe(404);
    expect((await call('DELETE', `incubators/${target}`, { token: B.user.token })).status).toBe(404);

    const aDevices = (await call('GET', 'devices', { token: A.user.token })).body;
    // B ne peut ni lire, ni réassigner, ni supprimer un module de A.
    expect((await call('PUT', `devices/${aDevices[0].id}`, {
      token: B.user.token, body: { incubator_id: B.incubators[0] },
    })).status).toBe(404);
    expect((await call('DELETE', `devices/${aDevices[0].id}`, { token: B.user.token })).status).toBe(404);
    // L'association ne se fait plus à la main dans le Cloud.
    const bDevices = (await call('GET', 'devices', { token: B.user.token })).body;
    const slaveB = bDevices.find((device) => device.role === 'slave');
    expect((await call('PUT', `devices/${slaveB.id}`, {
      token: B.user.token, body: { incubator_id: B.incubators[0] },
    })).status).toBe(400);
    // Le MASTER de B ne peut pas rattacher un module à une couveuse de A en
    // annonçant son identifiant.
    const stolen = await B.gw.sync({
      nodes: [...liveNodes(B), { hw: newMac(), id: A.incubators[2], role: 'slave', online: true, last_seen_s: 0,
        live: reading({ temperature: 11 }) }],
    });
    expect(stolen.body.rejected_nodes).toHaveLength(1);
    const liveA2 = await call('GET', `incubators/${A.incubators[2]}/telemetry/live`, { token: A.user.token });
    expect(liveA2.body?.temperature).not.toBe(11);
  });

  it('refuse un module déjà enregistré par un autre compte (usurpation de MAC)', async () => {
    const sync = await B.gw.sync({
      nodes: [...liveNodes(B), { hw: A.slaves[0], role: 'slave', online: true, last_seen_s: 0, live: reading({ temperature: 10 }) }],
      records: [{ hw: A.slaves[0], j: 1, s: 1, t: Math.floor(Date.now() / 1000), tv: true, ...reading({ temperature: 10 }) }],
    });
    expect(sync.body.rejected_nodes).toEqual([A.slaves[0]]);
    expect(sync.body.records.unknown_device).toBe(1);
    const live = await call('GET', `incubators/${A.incubators[1]}/telemetry/live`, { token: A.user.token });
    expect(live.body.latest_reading.temperature).not.toBe(10);
    // Enregistrer la MAC d'un module d'un autre compte comme MASTER : refusé.
    expect((await call('POST', 'devices', { token: B.user.token, body: { hardware_id: A.masterHw } })).status).toBe(409);
  });

  it('rejette une passerelle mal authentifiée et l’ancienne API à clé globale', async () => {
    expect((await gateway(A.masterHw, 'x'.repeat(43)).sync()).status).toBe(401);
    expect((await gateway(newMac(), 'x'.repeat(43)).sync()).status).toBe(401);
    const legacy = await call('POST', `incubators/${A.incubators[0]}/telemetry/readings`, {
      headers: { 'x-device-key': 'whatever' }, body: reading(),
    });
    expect(legacy.status).toBe(410);
  });

  it('achemine chaque commande vers le bon SLAVE et suit tous ses états', async () => {
    const created = await call('POST', `incubators/${A.incubators[2]}/commands`, {
      token: A.user.token, body: { actuator: 'temp_setpoint', action: '37.5' },
    });
    expect(created.status).toBe(202);
    expect(created.body).toMatchObject({ status: 'pending', target_hardware_id: A.slaves[1] });

    const delivered = await A.gw.sync({ nodes: liveNodes(A) });
    expect(delivered.body.commands).toEqual([
      { id: created.body.id, hw: A.slaves[1], actuator: 'temp_setpoint', action: '37.5' },
    ]);
    // Le MASTER de B ne reçoit jamais les commandes de A.
    expect((await B.gw.sync({ nodes: liveNodes(B) })).body.commands).toEqual([]);

    const statusOf = async () => (await call('GET', `incubators/${A.incubators[2]}/commands/${created.body.id}`,
      { token: A.user.token })).body.status;
    expect(await statusOf()).toBe('delivered');
    await A.gw.sync({ updates: [{ id: created.body.id, status: 'received' }] });
    expect(await statusOf()).toBe('received');
    await A.gw.sync({ updates: [{ id: created.body.id, status: 'acknowledged' }] });
    expect(await statusOf()).toBe('acknowledged');
    // Un état ne régresse jamais (accusé « received » retardé).
    await A.gw.sync({ updates: [{ id: created.body.id, status: 'received' }] });
    expect(await statusOf()).toBe('acknowledged');
    // Le MASTER de B ne peut pas modifier une commande de A.
    const other = await call('POST', `incubators/${A.incubators[1]}/commands`, {
      token: A.user.token, body: { actuator: 'debug_led', action: 'on' },
    });
    await A.gw.sync();
    const hijack = await B.gw.sync({ updates: [{ id: other.body.id, status: 'failed' }] });
    expect(hijack.body.updates_applied).toBe(0);
    await A.gw.sync({ updates: [{ id: other.body.id, status: 'acknowledged' }] });
  });

  it('entretien à distance : redémarrage, formatage et nom transmis à la couveuse', async () => {
    const before = Math.floor(Date.now() / 1000);
    // Le jeton est fixé par le serveur, jamais par le client.
    const reboot = await call('POST', `incubators/${A.incubators[2]}/commands`, {
      token: A.user.token, body: { actuator: 'reboot', action: 'maintenant' },
    });
    expect(reboot.status).toBe(202);
    expect(Number(reboot.body.action)).toBeGreaterThanOrEqual(before);
    const factory = await call('POST', `incubators/${A.incubators[2]}/commands`, {
      token: A.user.token, body: { actuator: 'factory_reset', action: 'x' },
    });
    expect(factory.status).toBe(202);
    expect(factory.body.action).toMatch(/^\d{10}$/);

    // Nouveau nom : enregistré en ligne et envoyé à la couveuse.
    const renamed = await call('PUT', `incubators/${A.incubators[2]}`, {
      token: A.user.token, body: { name: 'Poussins été' },
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Poussins été', command: { actuator: 'set_name', action: 'Poussins été' } });
    // Trop long pour l'écran de la couveuse : changé en ligne seulement.
    const longName = await call('PUT', `incubators/${A.incubators[2]}`, {
      token: A.user.token, body: { name: 'Couveuse du grand bâtiment nord' },
    });
    expect(longName.status).toBe(200);
    expect(longName.body.command).toBeNull();
    const badName = await call('POST', `incubators/${A.incubators[2]}/commands`, {
      token: A.user.token, body: { actuator: 'set_name', action: 'a"b' },
    });
    expect(badName.status).toBe(400);

    const delivered = (await A.gw.sync({ nodes: liveNodes(A) })).body.commands;
    expect(delivered.map((command) => command.actuator)).toEqual(['reboot', 'factory_reset', 'set_name']);
    expect(delivered.every((command) => command.hw === A.slaves[1])).toBe(true);
    expect(delivered[0].action).toBe(reboot.body.action);
    await A.gw.sync({ updates: delivered.map((command) => ({ id: command.id, status: 'acknowledged' })) });
  });

  it('commandes simultanées : chacune livrée une seule fois, dans l’ordre', async () => {
    const created = await Promise.all(Array.from({ length: 12 }, (_, index) => call(
      'POST', `incubators/${A.incubators[1 + (index % 3)]}/commands`,
      { token: A.user.token, body: { actuator: 'turn_interval', action: String(index + 1) } },
    )));
    expect(created.every((response) => response.status === 202)).toBe(true);
    // Deux synchronisations concurrentes (ex. MASTER redémarré pendant une requête).
    const [first, second] = await Promise.all([A.gw.sync(), A.gw.sync()]);
    const delivered = [...first.body.commands, ...second.body.commands];
    expect(delivered).toHaveLength(12);
    expect(new Set(delivered.map((command) => command.id)).size).toBe(12);
    for (const command of delivered) {
      const expectedHw = A.slaves[(Number(command.action) - 1) % 3];
      expect(command.hw).toBe(expectedHw);
    }
    await A.gw.sync({ updates: delivered.map((command) => ({ id: command.id, status: 'acknowledged' })) });
  });

  it('SLAVE déconnecté : signalé hors ligne, les autres couveuses continuent', async () => {
    await A.gw.sync({
      nodes: liveNodes(A, { [A.slaves[2]]: { online: false, last_seen_s: 90, live: null } }),
    });
    const offline = await call('GET', `incubators/${A.incubators[3]}/telemetry/live`, { token: A.user.token });
    expect(offline.body.link).toBe('module_offline');
    const list = (await call('GET', 'incubators', { token: A.user.token })).body;
    expect(list.find((item) => item.id === A.incubators[3])).toMatchObject({ status: 'offline', link: 'module_offline' });
    expect(list.find((item) => item.id === A.incubators[1])).toMatchObject({ status: 'online', link: 'online' });
    const fine = await call('GET', `incubators/${A.incubators[1]}/telemetry/live`, { token: A.user.token });
    expect(fine.body.link).toBe('online');
    const devices = (await call('GET', 'devices', { token: A.user.token })).body;
    expect(devices.find((device) => device.hardware_id === A.slaves[2]).online).toBe(false);
    // Reconnexion automatique.
    await A.gw.sync({ nodes: liveNodes(A) });
    const back = await call('GET', `incubators/${A.incubators[3]}/telemetry/live`, { token: A.user.token });
    expect(back.body.link).toBe('online');
  });

  it('MASTER redémarré : commande remise sans confirmation renvoyée, journal renvoyé sans doublon', async () => {
    const created = await call('POST', `incubators/${A.incubators[1]}/commands`, {
      token: A.user.token, body: { actuator: 'mixing_fan', action: 'auto' },
    });
    expect((await A.gw.sync()).body.commands.map((command) => command.id)).toContain(created.body.id);
    // Le MASTER redémarre avant d'avoir transmis : aucune confirmation reçue.
    await asTenant(A, "UPDATE device_commands SET delivered_at = NOW() - INTERVAL '31 seconds' WHERE id = $1", [created.body.id]);
    const again = await A.gw.sync();
    expect(again.body.commands.map((command) => command.id)).toContain(created.body.id);

    const now = Math.floor(Date.now() / 1000);
    const records = [1, 2, 3].map((seq) => ({ hw: A.slaves[0], j: 77, s: seq, t: now - 600 + seq * 60, tv: true, ...reading() }));
    const firstUpload = await A.gw.sync({ records });
    expect(firstUpload.body.records).toMatchObject({ stored: 3, duplicate: 0 });
    // Après redémarrage, le MASTER renvoie le même lot (accusé perdu).
    const replay = await A.gw.sync({ records });
    expect(replay.body.records).toMatchObject({ stored: 0, duplicate: 3 });
    expect(replay.body.records_ack).toBe(3);
  });

  it('MASTER redémarré après « reçue » : la commande est ré-interrogée sans régresser ni être ré-exécutée', async () => {
    const created = await call('POST', `incubators/${A.incubators[2]}/commands`, {
      token: A.user.token, body: { actuator: 'phase_auto', action: 'on' },
    });
    const first = await A.gw.sync();
    expect(first.body.commands.find((command) => command.id === created.body.id).poll).toBeUndefined();
    await A.gw.sync({ updates: [{ id: created.body.id, status: 'received' }] });
    // Pas encore d'interrogation : le résultat peut encore arriver normalement.
    expect((await A.gw.sync()).body.commands.map((command) => command.id)).not.toContain(created.body.id);
    // 61 s sans nouvelle (le MASTER a redémarré et perdu la commande).
    await asTenant(A, `UPDATE device_commands SET delivered_at = NOW() - INTERVAL '61 seconds',
                         updated_at = NOW() - INTERVAL '61 seconds' WHERE id = $1`, [created.body.id]);
    const repoll = await A.gw.sync();
    expect(repoll.body.commands.find((command) => command.id === created.body.id))
      .toMatchObject({ hw: A.slaves[1], actuator: 'phase_auto', action: 'on', poll: true });
    const state = await asTenant(A, 'SELECT status, delivery_count, updated_at < NOW() - INTERVAL \'60 seconds\' AS stale FROM device_commands WHERE id = $1', [created.body.id]);
    expect(state.rows[0]).toMatchObject({ status: 'received', delivery_count: 1, stale: true });
    // Une seule interrogation par minute.
    expect((await A.gw.sync()).body.commands.map((command) => command.id)).not.toContain(created.body.id);
    await A.gw.sync({ updates: [{ id: created.body.id, status: 'acknowledged' }] });
    const final = await call('GET', `incubators/${A.incubators[2]}/commands/${created.body.id}`, { token: A.user.token });
    expect(final.body.status).toBe('acknowledged');
  });

  it('coupure puis retour d’Internet : état hors ligne, puis rattrapage du journal et des commandes', async () => {
    const motor = await call('POST', `incubators/${B.incubators[1]}/commands`, {
      token: B.user.token, body: { actuator: 'turning_motor', action: 'trigger' },
    });
    const setting = await call('POST', `incubators/${B.incubators[1]}/commands`, {
      token: B.user.token, body: { actuator: 'hum_setpoint', action: '60' },
    });
    // Internet coupé : plus aucune synchronisation depuis 10 minutes.
    await asTenant(B, `UPDATE devices SET last_seen_at = NOW() - INTERVAL '10 minutes'
                  WHERE owner_user_id = $1`, [B.user.id]);
    await asTenant(B, `UPDATE incubator_latest_readings SET recorded_at = NOW() - INTERVAL '10 minutes'
                  WHERE incubator_id = ANY($1)`, [B.incubators]);
    await asTenant(B, `UPDATE device_commands SET created_at = NOW() - INTERVAL '10 minutes'
                  WHERE id = ANY($1)`, [[motor.body.id, setting.body.id]]);
    const during = await call('GET', `incubators/${B.incubators[1]}/telemetry/live`, { token: B.user.token });
    expect(during.body).toMatchObject({ status: 'offline', link: 'gateway_offline' });

    // Retour : le retournement trop ancien expire, le réglage est livré.
    const back = await B.gw.sync({ nodes: liveNodes(B) });
    const ids = back.body.commands.map((command) => command.id);
    expect(ids).toContain(setting.body.id);
    expect(ids).not.toContain(motor.body.id);
    const motorState = await call('GET', `incubators/${B.incubators[1]}/commands/${motor.body.id}`, { token: B.user.token });
    expect(motorState.body).toMatchObject({ status: 'expired', status_detail: 'Non transmise à temps' });
    const after = await call('GET', `incubators/${B.incubators[1]}/telemetry/live`, { token: B.user.token });
    expect(after.body.link).toBe('online');
  });

  it('synchronisation après une longue période hors ligne : horodatage d’origine conservé', async () => {
    const now = Math.floor(Date.now() / 1000);
    const start = now - 3 * 86400;
    const all = Array.from({ length: 600 }, (_, index) => ({
      hw: B.slaves[0], j: 4242, s: index + 1, t: start + index * 420, tv: true,
      ...reading({ temperature: 36 + (index % 20) / 10 }),
    }));
    // Envoi par lots de 200 (limite par synchronisation), comme le firmware.
    for (let offset = 0; offset < all.length; offset += 200) {
      const batch = await B.gw.sync({ records: all.slice(offset, offset + 200) });
      expect(batch.body.records.stored).toBe(200);
    }
    const history = await call('GET', `incubators/${B.incubators[1]}/telemetry/history&period=7d`, { token: B.user.token });
    const fromJournal = history.body.filter((row) => row.temperature >= 36 && row.temperature < 38);
    expect(fromJournal.length).toBeGreaterThanOrEqual(600);
    expect(new Date(history.body[0].timestamp).getTime() / 1000).toBeCloseTo(start, -1);
    // Horloge non synchronisée : heure de réception, signalée comme estimée.
    const estimated = await B.gw.sync({ records: [{ hw: B.slaves[0], j: 4242, s: 601, t: 1000, tv: false, ...reading() }] });
    expect(estimated.body.records.stored).toBe(1);
    const row = await asTenant(B, 'SELECT payload FROM telemetry_readings WHERE journal_id = 4242 AND record_seq = 601');
    expect(row.rows[0].payload.time_estimated).toBe(true);
  });

  it('un enregistrement invalide ou d’un module non associé ne bloque jamais la file', async () => {
    const unassigned = newMac();
    const response = await C.gw.sync({
      nodes: [{ hw: unassigned, role: 'slave', online: true, last_seen_s: 0 }],
      records: [
        { hw: C.masterHw, j: 9, s: 1, t: Math.floor(Date.now() / 1000), tv: true, ...reading({ temperature: 'NaN' }) },
        { hw: unassigned, j: 1, s: 1, t: Math.floor(Date.now() / 1000), tv: true, ...reading() },
        { hw: C.masterHw, j: 9, s: 2, t: Math.floor(Date.now() / 1000), tv: true, ...reading() },
      ],
    });
    expect(response.status).toBe(200);
    expect(response.body.records_ack).toBe(3);
    expect(response.body.records).toMatchObject({ stored: 1, invalid: 1, unassigned: 1 });
  });

  it('une commande destinée à une couveuse dont le module a été réassigné expire au lieu d’être mal routée', async () => {
    const created = await call('POST', `incubators/${A.incubators[3]}/commands`, {
      token: A.user.token, body: { actuator: 'turning_motor', action: 'trigger' },
    });
    const devices = (await call('GET', 'devices', { token: A.user.token })).body;
    const moved = devices.find((device) => device.hardware_id === A.slaves[2]);
    const spare = (await call('POST', 'incubators', { token: A.user.token, body: { name: 'A5' } })).body.id;
    // Le module porte désormais l'identifiant d'une autre couveuse (reconfiguré localement).
    A.ids[A.slaves[2]] = spare;
    const sync = await A.gw.sync({ nodes: liveNodes(A) });
    const after = (await call('GET', 'devices', { token: A.user.token })).body;
    expect(after.find((device) => device.id === moved.id).incubator_id).toBe(spare);
    expect(sync.body.commands.map((command) => command.id)).not.toContain(created.body.id);
    const state = await call('GET', `incubators/${A.incubators[3]}/commands/${created.body.id}`, { token: A.user.token });
    expect(state.body).toMatchObject({ status: 'expired', status_detail: 'Module réassigné à une autre couveuse' });
    // Sans module, aucune commande ne peut être créée pour cette couveuse.
    expect((await call('POST', `incubators/${A.incubators[3]}/commands`, {
      token: A.user.token, body: { actuator: 'debug_led', action: 'on' },
    })).status).toBe(409);
  });

  it('valide les commandes et les identifiants', async () => {
    for (const [actuator, action] of [['temp_setpoint', '45'], ['temp_setpoint', 'abc'], ['hum_setpoint', '120'],
      ['unknown', 'on'], ['set_time', '123']]) {
      expect((await call('POST', `incubators/${A.incubators[1]}/commands`, {
        token: A.user.token, body: { actuator, action },
      })).status).toBe(400);
    }
    expect((await call('POST', 'devices', { token: A.user.token, body: { hardware_id: 'zz' } })).status).toBe(400);
    expect((await call('GET', `incubators/${A.incubators[1]}/commands/xyz`, { token: A.user.token })).status).toBe(404);
  });

  it('la rotation de clé révoque immédiatement l’ancienne clé du MASTER', async () => {
    const devices = (await call('GET', 'devices', { token: C.user.token })).body;
    const rotated = await call('POST', `devices/${devices[0].id}/rotate-key`, { token: C.user.token });
    expect(rotated.status).toBe(200);
    expect((await C.gw.sync()).status).toBe(401);
    expect((await gateway(C.masterHw, rotated.body.device_key).sync()).status).toBe(200);
  });

  it('organisation par CLOUD_INCUBATOR_ID : clé liée à sa couveuse et à son module', async () => {
    const user = await createUser('ORG');
    const mine = (await call('POST', 'incubators', { token: user.token, body: { name: 'ORG maître' } })).body.id;
    const registered = await call('POST', 'devices', { token: user.token, body: { incubator_id: mine } });
    expect(registered.status).toBe(201);
    // Une seule activation par couveuse.
    expect((await call('POST', 'devices', { token: user.token, body: { incubator_id: mine } })).status).toBe(409);
    expect((await call('POST', 'devices', { token: user.token, body: {} })).status).toBe(400);
    const key = registered.body.device_key;
    const hw = newMac();
    // Clé utilisée avec l'identifiant d'une autre couveuse : refusée.
    const other = randomUUID();
    expect((await gateway(hw, key).sync({ nodes: [{ hw, id: other, role: 'master', online: true }] })).status).toBe(409);
    // Premier contact correct : l'adresse est relevée et figée.
    const first = await gateway(hw, key).sync({ nodes: [{ hw, id: mine, role: 'master', online: true }] });
    expect(first.status).toBe(200);
    expect((await gateway(newMac(), key).sync()).status).toBe(401);  // clé copiée sur un autre module

    // Couveuse configurée localement, inconnue du Cloud : créée automatiquement.
    const fresh = randomUUID();
    const freshHw = newMac();
    const duplicateHw = newMac();
    const sync = await gateway(hw, key).sync({
      nodes: [{ hw, id: mine, role: 'master', online: true },
        { hw: freshHw, id: fresh, name: 'Couveuse garage', role: 'slave', online: true, last_seen_s: 1, live: reading() },
        // Même identifiant flashé sur un second module : refusé.
        { hw: duplicateHw, id: fresh, name: 'Copie', role: 'slave', online: true, last_seen_s: 1,
          live: reading({ temperature: 12 }) }],
    });
    expect(sync.status).toBe(200);
    expect(sync.body.rejected_nodes).toEqual([duplicateHw]);
    const incubators = (await call('GET', 'incubators', { token: user.token })).body;
    expect(incubators.find((item) => item.id === fresh)).toMatchObject({ name: 'Couveuse garage' });
    const live = await call('GET', `incubators/${fresh}/telemetry/live`, { token: user.token });
    expect(live.body.temperature).not.toBe(12);
    const devices = (await call('GET', 'devices', { token: user.token })).body;
    expect(devices.find((device) => device.hardware_id === freshHw)).toMatchObject({ role: 'slave', incubator_id: fresh });

    // La couveuse SLAVE est promue MASTER localement puis activée dans le Cloud.
    const promoted = await call('POST', 'devices', { token: user.token, body: { incubator_id: fresh } });
    expect(promoted.status).toBe(201);
    expect(promoted.body.device).toMatchObject({ hardware_id: freshHw, role: 'slave' });
    expect((await gateway(freshHw, promoted.body.device_key).sync({
      nodes: [{ hw: freshHw, id: fresh, role: 'master', online: true }],
    })).status).toBe(200);
    const after = (await call('GET', 'devices', { token: user.token })).body;
    expect(after.find((device) => device.hardware_id === freshHw)).toMatchObject({ role: 'master', gateway_id: null });

    // Supprimer une couveuse dont le MASTER ne s'est jamais connecté le retire aussi.
    const pending = (await call('POST', 'incubators', { token: user.token, body: { name: 'ORG attente' } })).body.id;
    expect((await call('POST', 'devices', { token: user.token, body: { incubator_id: pending } })).status).toBe(201);
    expect((await call('DELETE', `incubators/${pending}`, { token: user.token })).status).toBe(204);
    const remaining = (await call('GET', 'devices', { token: user.token })).body;
    expect(remaining.some((device) => device.incubator_id === pending)).toBe(false);
  });
});
