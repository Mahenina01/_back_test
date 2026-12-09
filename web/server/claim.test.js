// Ajout d'une couveuse par son numéro (PostgreSQL réel, RLS appliquée) :
//   TEST_DATABASE_URL=postgres://user@127.0.0.1:5432/couveuse_test npx vitest run server/claim.test.js
// La couveuse se présente seule une fois en ligne (sa propre clé, son numéro) ;
// le premier compte qui saisit son numéro en devient propriétaire.
import { randomBytes, randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

let handler;
let query;
let withTenant;

async function call(method, path, { body, token, headers = {} } = {}) {
  // Adresse différente à chaque appel : la limite de débit n'est pas l'objet de ces tests.
  const allHeaders = { 'x-real-ip': `198.51.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`, ...headers };
  if (token) allHeaders.authorization = `Bearer ${token}`;
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(payload = '') { this.body = payload; },
  };
  await handler({ method, url: `/api?path=${path}`, headers: allHeaders, body }, response);
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

let counter = 0;
async function createUser(label) {
  counter += 1;
  const email = `claim-${label}-${counter}-${Date.now()}@example.com`;
  await call('POST', 'auth/register', { body: { full_name: `Compte ${label}`, email, password: 'password-123' } });
  const login = await call('POST', 'auth/login', { body: { email, password: 'password-123' } });
  return { token: login.body.access_token, id: login.body.user.id };
}

// Fin d'adresse aléatoire : le numéro court (INCUB-XXXXXX) en dépend, et la
// base de test garde les couveuses des exécutions précédentes.
function newMac() {
  return `30AEA4${randomBytes(3).toString('hex').toUpperCase()}`;
}
const shortNumber = (hw) => `INCUB-${hw.slice(-6)}`;

// Couveuse MASTER telle que le firmware la présente : clé créée par elle-même
// (64 caractères hexadécimaux), numéro, adresse ; ses SLAVES dans nodes.
function couveuse({ slaves = 0, name = 'Couveuse atelier', hw = newMac() } = {}) {
  const id = randomUUID();
  const key = randomBytes(32).toString('hex');
  const slaveList = Array.from({ length: slaves }, () => ({ hw: newMac(), id: randomUUID() }));
  const nodes = () => [
    { hw, id, name, role: 'master', online: true, last_seen_s: 0 },
    ...slaveList.map((slave, index) => ({ hw: slave.hw, id: slave.id, name: `SLAVE ${index + 1}`, role: 'slave', online: true, last_seen_s: 1 })),
  ];
  return {
    hw, id, key, slaves: slaveList,
    sync: (overrides = {}) => call('POST', 'gateway/sync', {
      headers: { 'x-device-id': overrides.hw ?? hw, 'x-device-key': overrides.key ?? key, 'x-incubator-id': overrides.id ?? id },
      body: { fw_version: '0.6.0', nodes: nodes(), records: [], updates: [] },
    }),
  };
}

const claim = (user, number, name) => call('POST', 'devices/claim', { token: user.token, body: { number, ...(name ? { name } : {}) } });

describeDb('ajout d’une couveuse par son numéro (PostgreSQL réel)', () => {
  let A;
  let B;

  beforeAll(async () => {
    process.env.DATABASE_URL = DATABASE_URL;
    process.env.JWT_SECRET = 'integration-test-secret-with-32-characters!';
    ({ default: handler } = await import('../api/index.js'));
    ({ query, withTenant } = await import('./db.js'));
    await query('SELECT 1');
    await query('DELETE FROM auth_rate_limits');
    [A, B] = [await createUser('A'), await createUser('B')];
  });

  it('une couveuse en ligne sans compte attend, sans rien enregistrer', async () => {
    const c = couveuse();
    const first = await c.sync();
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ claimed: false, records_ack: 0, commands: [] });
    expect((await c.sync()).body.claimed).toBe(false);  // présentations suivantes : même réponse
    expect((await call('GET', 'devices', { token: A.token })).body).toEqual([]);
    // Même numéro présenté par une autre carte (autre clé) : refusé.
    const copy = await c.sync({ hw: newMac(), key: randomBytes(32).toString('hex') });
    expect(copy.status).toBe(409);
    // Sans numéro, une clé inconnue reste refusée.
    expect((await call('POST', 'gateway/sync', {
      headers: { 'x-device-id': newMac(), 'x-device-key': randomBytes(32).toString('hex') }, body: {},
    })).status).toBe(401);
  });

  it('le rôle locataire ne peut pas lire les couveuses en attente', async () => {
    await expect(withTenant(A.id, (db) => db.query('SELECT incubator_id FROM unclaimed_gateways'))).rejects.toThrow();
  });

  it('numéro invalide, inconnu ou couveuse hors ligne : refus explicite', async () => {
    expect((await claim(A, 'pas-un-numero')).status).toBe(400);
    expect((await claim(A, randomUUID())).status).toBe(404);
    const c = couveuse();
    await c.sync();
    await query("UPDATE unclaimed_gateways SET last_seen_at = NOW() - INTERVAL '10 minutes' WHERE incubator_id = $1", [c.id]);
    expect((await claim(A, c.id)).status).toBe(409);
    expect((await call('GET', 'devices', { token: A.token })).body).toEqual([]);
  });

  it('le premier compte devient propriétaire ; aucun autre compte ne peut plus la prendre', async () => {
    const c = couveuse({ slaves: 2 });
    await c.sync();
    // Saisie libre : majuscules, sans tirets, espaces.
    const typed = ` ${c.id.replace(/-/g, '').toUpperCase()} `;
    const added = await claim(A, typed, 'Bâtiment A');
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ incubator: { id: c.id, name: 'Bâtiment A' }, slaves: 2 });

    const devices = (await call('GET', 'devices', { token: A.token })).body;
    expect(devices.find((device) => device.incubator_id === c.id)).toMatchObject({
      role: 'master', hardware_id: c.hw, online: true, has_key: true, awaiting_first_contact: false,
    });
    // Sa présentation suivante est authentifiée : ses SLAVES apparaissent.
    const next = await c.sync();
    expect(next.status).toBe(200);
    expect(next.body.claimed).toBe(true);
    expect(next.body.rejected_nodes).toEqual([]);
    const incubators = (await call('GET', 'incubators', { token: A.token })).body.map((item) => item.id);
    expect(incubators).toEqual(expect.arrayContaining([c.id, ...c.slaves.map((slave) => slave.id)]));
    expect((await query('SELECT 1 FROM unclaimed_gateways WHERE incubator_id = $1', [c.id])).rows).toHaveLength(0);

    expect((await claim(B, c.id)).status).toBe(409);       // autre compte
    expect((await claim(B, c.slaves[0].id)).status).toBe(409);
    expect((await claim(A, c.id)).status).toBe(409);       // déjà dans ce compte
    expect((await call('GET', 'incubators', { token: B.token })).body).toEqual([]);
  });

  it('le numéro d’un SLAVE ajoute tout son groupe (MASTER compris)', async () => {
    const c = couveuse({ slaves: 1 });
    await c.sync();
    const added = await claim(B, c.slaves[0].id);
    expect(added.status).toBe(201);
    expect(added.body.incubator.id).toBe(c.id);
    expect((await c.sync()).body.claimed).toBe(true);
    const devices = (await call('GET', 'devices', { token: B.token })).body;
    expect(devices.find((device) => device.hardware_id === c.slaves[0].hw)).toMatchObject({ role: 'slave', incubator_id: c.slaves[0].id });
  });

  it('le numéro court INCUB-XXXXXX (fin de l’adresse de la carte) suffit', async () => {
    const c = couveuse({ slaves: 1 });
    await c.sync();
    expect((await claim(A, 'INCUB-12')).status).toBe(400);
    expect((await claim(A, shortNumber(newMac()))).status).toBe(404);
    // Saisie libre : minuscules, espaces, sans tiret.
    const added = await claim(A, ` incub ${c.hw.slice(-6).toLowerCase()} `);
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ incubator: { id: c.id }, slaves: 1 });
    expect((await c.sync()).body.claimed).toBe(true);
    expect((await claim(A, shortNumber(c.hw))).status).toBe(409);  // déjà dans ce compte
    expect((await claim(B, shortNumber(c.hw))).status).toBe(404);  // autre compte : introuvable
    expect((await call('GET', 'incubators', { token: B.token })).body.map((item) => item.id)).not.toContain(c.id);
  });

  it('numéro court d’un SLAVE : son MASTER est ajouté avec lui', async () => {
    const c = couveuse({ slaves: 1 });
    await c.sync();
    const added = await claim(B, shortNumber(c.slaves[0].hw));
    expect(added.status).toBe(201);
    expect(added.body.incubator.id).toBe(c.id);
    expect((await c.sync()).body.claimed).toBe(true);
  });

  it('deux couveuses en ligne avec le même numéro court : aucune n’est ajoutée', async () => {
    const first = couveuse();
    const second = couveuse({ hw: `24D7EB${first.hw.slice(-6)}` });
    await first.sync();
    await second.sync();
    expect((await claim(A, shortNumber(first.hw))).status).toBe(409);
    // L'une ne se présente plus depuis longtemps : l'autre peut être ajoutée.
    await query("UPDATE unclaimed_gateways SET last_seen_at = NOW() - INTERVAL '10 minutes' WHERE incubator_id = $1", [first.id]);
    const added = await claim(A, shortNumber(first.hw));
    expect(added.status).toBe(201);
    expect(added.body.incubator.id).toBe(second.id);
  });

  it('deux comptes en même temps : un seul propriétaire', async () => {
    const c = couveuse();
    await c.sync();
    const [first, second] = await Promise.all([claim(A, c.id), claim(B, c.id)]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
  });

  it('retirée du compte : seul son propriétaire peut la rajouter ; supprimée : elle est libérée', async () => {
    const c = couveuse();
    await c.sync();
    expect((await claim(A, c.id)).status).toBe(201);
    await c.sync();
    const device = (await call('GET', 'devices', { token: A.token })).body.find((item) => item.incubator_id === c.id);
    // « Retirer du compte » : sa clé n'est plus reconnue, elle se présente de nouveau.
    expect((await call('DELETE', `devices/${device.id}`, { token: A.token })).status).toBe(204);
    expect((await c.sync()).body.claimed).toBe(false);
    expect((await claim(B, c.id)).status).toBe(409);       // le numéro reste à A (historique gardé)
    expect((await claim(A, c.id)).status).toBe(201);
    expect((await c.sync()).body.claimed).toBe(true);

    // « Supprimer » la couveuse : elle quitte le compte et peut être cédée.
    expect((await call('DELETE', `incubators/${c.id}`, { token: A.token })).status).toBe(204);
    expect((await c.sync()).body.claimed).toBe(false);
    expect((await claim(B, c.id)).status).toBe(201);
    expect((await c.sync()).body.claimed).toBe(true);
  });

  it('carte remplacée ou clé perdue : le propriétaire la rajoute avec le même numéro', async () => {
    const c = couveuse();
    await c.sync();
    expect((await claim(A, c.id)).status).toBe(201);
    expect((await c.sync()).body.claimed).toBe(true);
    // Nouvelle carte qui reprend le numéro : refusée tant que l'ancienne se synchronise.
    const replacement = { hw: newMac(), key: randomBytes(32).toString('hex') };
    expect((await c.sync(replacement)).body.claimed).toBe(false);
    expect((await claim(A, c.id)).status).toBe(409);
    // L'ancienne carte ne se synchronise plus : la nouvelle prend sa place.
    await withTenant(A.id, (db) => db.query(
      "UPDATE devices SET last_seen_at = NOW() - INTERVAL '1 hour' WHERE incubator_id = $1", [c.id]));
    await c.sync(replacement);
    expect((await claim(A, c.id)).status).toBe(201);
    expect((await c.sync(replacement)).body.claimed).toBe(true);
    expect((await c.sync()).status).toBe(200);  // l'ancienne clé : de nouveau « en attente »
    const devices = (await call('GET', 'devices', { token: A.token })).body.filter((item) => item.incubator_id === c.id);
    expect(devices).toHaveLength(1);
    expect(devices[0].hardware_id).toBe(replacement.hw);
  });
});
