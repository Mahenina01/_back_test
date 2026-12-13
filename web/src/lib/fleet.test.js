import { describe, expect, it } from 'vitest';

import { filterGroups, groupByMaster, matchesFilter } from './fleet';

describe('groupByMaster', () => {
  const list = [
    { id: 1, device_role: 'master', hardware_id: 'AABBCCDDEEFF' },
    { id: 2, device_role: 'slave', gateway_hardware_id: 'aabbccddeeff' },
    { id: 3, device_role: 'master', hardware_id: '112233445566' },
    { id: 4, device_role: 'slave', gateway_hardware_id: '112233445566' },
    { id: 5, device_role: 'slave', gateway_hardware_id: 'AABBCCDDEEFF' },
    { id: 6, device_role: 'slave', gateway_hardware_id: '999999999999' },
    { id: 7, device_role: null },
    { id: 8, device_role: 'unconfigured' },
  ];

  it('place chaque SLAVE sous son MASTER', () => {
    const { networks } = groupByMaster(list);
    expect(networks.map((n) => [n.master.id, n.slaves.map((s) => s.id)])).toEqual([[1, [2, 5]], [3, [4]]]);
  });

  it('isole les SLAVES sans MASTER et les couveuses sans carte', () => {
    const { orphans, unlinked } = groupByMaster(list);
    expect(orphans.map((s) => s.id)).toEqual([6]);
    expect(unlinked.map((s) => s.id)).toEqual([7, 8]);
  });

  it('accepte une liste vide', () => {
    expect(groupByMaster()).toEqual({ networks: [], orphans: [], unlinked: [] });
  });
});

describe('filtres du tableau de bord', () => {
  const master = { id: 1, nom: 'Poules', device_role: 'master', hardware_id: 'AABBCCDDEEFF', link: 'online', cycle: {} };
  const canard = { id: 2, nom: 'Canards élevage', device_role: 'slave', hardware_id: '112233C1B3B9', gateway_hardware_id: 'AABBCCDDEEFF', link: 'module_offline', active_alarms: 2 };
  const caille = { id: 3, nom: 'Cailles', device_role: 'slave', hardware_id: '1122334455AA', gateway_hardware_id: 'AABBCCDDEEFF', link: 'online' };
  const autre = { id: 4, nom: 'Dindes', device_role: 'master', hardware_id: '665544332211', link: 'gateway_offline' };
  const seule = { id: 5, nom: 'Sans carte', device_role: null, link: 'no_device' };
  const groups = groupByMaster([master, canard, caille, autre, seule]);

  it('cherche par nom sans accents et par numéro', () => {
    expect(matchesFilter(canard, { query: 'ELEVAGE' })).toBe(true);
    expect(matchesFilter(canard, { query: 'incub-c1b3b9' })).toBe(true);
    expect(matchesFilter(canard, { query: 'c1b3' })).toBe(true);
    expect(matchesFilter(caille, { query: 'canard' })).toBe(false);
  });

  it('filtre par état', () => {
    expect(matchesFilter(canard, { status: 'offline' })).toBe(true);
    expect(matchesFilter(autre, { status: 'offline' })).toBe(true);
    expect(matchesFilter(master, { status: 'offline' })).toBe(false);
    expect(matchesFilter(canard, { status: 'alerts' })).toBe(true);
    expect(matchesFilter(master, { status: 'running' })).toBe(true);
  });

  it('garde le réseau d’une SLAVE trouvée, MASTER réduit à son en-tête', () => {
    const result = filterGroups(groups, { status: 'alerts' });
    expect(result.networks).toHaveLength(1);
    expect(result.networks[0]).toMatchObject({ masterShown: false, totalSlaves: 2 });
    expect(result.networks[0].slaves.map((s) => s.id)).toEqual([2]);
    expect(result.unlinked).toEqual([]);
  });

  it('n’affiche que le réseau du MASTER choisi', () => {
    const result = filterGroups(groups, { master: 4 });
    expect(result.networks.map((n) => n.master.id)).toEqual([4]);
    expect(result.unlinked).toEqual([]);
  });

  it('filtre par type MASTER ou SLAVE', () => {
    const masters = filterGroups(groups, { role: 'master' });
    expect(masters.networks.map((n) => [n.master.id, n.masterShown, n.slaves.length, n.slavesHidden])).toEqual([[1, true, 0, true], [4, true, 0, true]]);
    expect(masters.unlinked).toEqual([]);
    const slaves = filterGroups(groups, { role: 'slave' });
    expect(slaves.networks.map((n) => [n.master.id, n.masterShown, n.slaves.map((x) => x.id)])).toEqual([[1, false, [2, 3]]]);
    expect(slaves.unlinked).toEqual([]);
    expect(matchesFilter(canard, { role: 'slave', status: 'alerts' })).toBe(true);
    expect(matchesFilter(canard, { role: 'master' })).toBe(false);
  });

  it('sans filtre, tout reste visible', () => {
    const result = filterGroups(groups, {});
    expect(result.networks.map((n) => [n.master.id, n.masterShown, n.slaves.length])).toEqual([[1, true, 2], [4, true, 0]]);
    expect(result.unlinked.map((s) => s.id)).toEqual([5]);
  });
});
