import { describe, expect, it } from 'vitest';

import { groupByMaster } from './fleet';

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
