import {
  afterEach, describe, expect, it, vi,
} from 'vitest';

import { findMaster } from './espClient';

const UID = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';

// Réseau simulé : adresse → réponse de /api/info (absente : personne ne répond).
function network(devices) {
  const seen = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const host = new URL(url).host;
    seen.push(host);
    const info = devices[host];
    if (!info) throw new TypeError('Failed to fetch');
    return { ok: true, status: 200, json: async () => info };
  }));
  return seen;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('recherche du MASTER sans adresse saisie', () => {
  it('prend le MASTER du point d’accès, quel qu’il soit', async () => {
    network({ '192.168.4.1': { role: 'master', id: OTHER } });
    const found = await findMaster({ hosts: ['192.168.4.1'], uid: UID });
    expect(found).toMatchObject({ host: '192.168.4.1', info: { id: OTHER } });
  });

  it('ignore une couveuse qui n’est pas MASTER', async () => {
    network({ '192.168.4.1': { role: 'slave', id: OTHER } });
    expect(await findMaster({ hosts: ['192.168.4.1'] })).toBeNull();
  });

  it('retrouve le MASTER sur le Wi-Fi de la ferme quand son adresse a changé', async () => {
    const seen = network({ '192.168.1.57': { role: 'master', id: UID.toUpperCase() }, '192.168.1.80': { role: 'master', id: OTHER } });
    const found = await findMaster({ hosts: ['192.168.1.37'], uid: UID, subnets: ['192.168.1.37'] });
    expect(found.host).toBe('192.168.1.57');
    expect(seen).toContain('192.168.1.37');      // ancienne adresse essayée d'abord
    expect(seen).not.toContain('192.168.2.1');   // jamais hors du réseau connu
  });

  it('sur la ferme, refuse un autre MASTER que celui attendu', async () => {
    network({ '10.0.0.9': { role: 'master', id: OTHER } });
    expect(await findMaster({ uid: UID, subnets: ['10.0.0.4'] })).toBeNull();
  });

  it('ne cherche jamais hors des réseaux locaux', async () => {
    const seen = network({});
    expect(await findMaster({ hosts: ['8.8.8.8'], subnets: ['8.8.8.8'] })).toBeNull();
    expect(seen).toEqual([]);
  });
});
