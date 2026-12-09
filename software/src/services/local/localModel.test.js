import { describe, expect, it } from 'vitest';

import { parseHost } from './espClient';
import {
  activeConditions, clockOffset, journalRecords, modulesFromKnown, modulesFromState, organiseActions, reconcileAlerts,
} from './localModel';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const status = {
  role: 'master', id: A.toUpperCase(), name: 'Bâtiment A', hw: 'AAAAAAAAAAAA', fw: '0.6.0', cloud: false,
  live: { temperature: 37.7, humidity: 55, target_temperature: 37.7, temp_high_alarm: false, incubation_day: 4, device_time: 1765000000 },
  nodes: [
    { id: B, name: 'Couveuse 1', hw: 'BBBBBBBBBBBB', online: true, last_seen_s: 1, fw: '0.6.0', live: { temperature: 39, temp_high_alarm: true } },
    { id: C, hw: 'CCCCCCCCCCCC', online: false, last_seen_s: 600, pending: 3 },
  ],
};

describe('adresses locales', () => {
  it('accepte uniquement le réseau local', () => {
    expect(parseHost('192.168.4.1')).toBe('192.168.4.1');
    expect(parseHost('http://10.0.0.7:8080/')).toBe('10.0.0.7:8080');
    expect(parseHost('couveuse.local')).toBe('couveuse.local');
    expect(parseHost('172.20.1.2')).toBe('172.20.1.2');
    expect(parseHost('8.8.8.8')).toBeNull();
    expect(parseHost('esp32-led-control-sage.vercel.app')).toBeNull();
    expect(parseHost('172.32.0.1')).toBeNull();
  });
});

describe('couveuses jointes par le MASTER', () => {
  it('désigne chaque couveuse par son CLOUD_INCUBATOR_ID, jamais par son adresse', () => {
    const modules = modulesFromState(status, { names: { [B]: 'Serre' }, receivedAt: 1_000_000_000 });
    expect(modules.map((m) => [m.uid, m.device_role, m.link, m.masterUid])).toEqual([
      [A, 'master', 'local_ok', null], [B, 'slave', 'local_ok', A], [C, 'slave', 'module_offline', A],
    ]);
    expect(modules.map((m) => m.nom)).toEqual(['Bâtiment A', 'Serre', 'Couveuse cccc']);
    expect(modules[2].latest).toBeNull();
    expect(modules[0].cycle.current_day).toBe(4);
  });

  it('accepte un ancien firmware sans identifiant (adresse interne en secours)', () => {
    const [own] = modulesFromState({ role: 'master', hw: 'AAAAAAAAAAAA', live: {} });
    expect(own.uid).toBe('AAAAAAAAAAAA');
  });

  it('n’affiche hors connexion que les couveuses du MASTER choisi', () => {
    const known = [
      { uid: A, role: 'master' }, { uid: B, role: 'slave', masterUid: A, alias: 'Serre' }, { uid: C, role: 'master' },
    ];
    expect(modulesFromKnown(known, 'local_unreachable', A).map((m) => m.nom)).toEqual(['Couveuse MASTER', 'Serre']);
    expect(modulesFromKnown(known, 'local_unreachable')).toHaveLength(3);
  });

  it('marque tout injoignable quand le MASTER ne répond plus', () => {
    expect(modulesFromState(status, { reachable: false }).every((m) => m.link === 'local_unreachable')).toBe(true);
  });
});

describe('alertes locales', () => {
  it('ouvre puis clôt une alerte selon les mesures réelles', () => {
    const modules = modulesFromState(status);
    const conditions = activeConditions(modules);
    expect(conditions.map((c) => `${c.uid}:${c.type}`)).toEqual([`${B}:temp_high`, `${C}:offline`]);
    const opened = reconcileAlerts([], conditions, { now: 1 });
    expect(opened).toHaveLength(2);
    expect(reconcileAlerts(opened, conditions, { now: 2 })).toHaveLength(0);
    const closed = reconcileAlerts(opened, [conditions[1]], { now: 3 });
    expect(closed).toEqual([expect.objectContaining({ type: 'temp_high', endedAt: 3 })]);
  });

  it('ne clôt rien quand le MASTER est injoignable (état inconnu)', () => {
    const opened = reconcileAlerts([], activeConditions(modulesFromState(status)), { now: 1 });
    expect(reconcileAlerts(opened, [], { now: 2, reachable: false })).toHaveLength(0);
  });
});

describe('horodatage du journal', () => {
  it('garde l’heure du module quand elle est juste', () => {
    expect(clockOffset({ device_time: 1765000000 }, 1765000000 * 1000 + 30000)).toBe(0);
  });
  it('recale un module dont l’horloge n’est pas réglée', () => {
    const offset = clockOffset({ device_time: 3600 }, 1765000000000);
    expect(offset).toBe(1765000000000 - 3600000);
    const [record] = journalRecords(A, [{ device_time: 3540, temperature: 37.5 }], offset);
    expect(record.uid).toBe(A);
    expect(record.t).toBe(Math.floor((1765000000000 - 60000) / 60000) * 60000);
  });
  it('ignore le journal si l’heure du module est inconnue', () => {
    expect(journalRecords('A', [{ device_time: 10 }], null)).toEqual([]);
  });
});

describe('organisation locale', () => {
  it('propose les actions selon le rôle et l’association', () => {
    expect(organiseActions({ role: 'slave', assigned: false }, { isMember: false })).toEqual(['join', 'identify', 'promote']);
    expect(organiseActions({ role: 'slave', assigned: true }, { isMember: false })).toEqual(['join', 'identify']);
    expect(organiseActions({ role: 'slave', assigned: true }, { isMember: true })).toEqual(['identify', 'promote', 'leave']);
    expect(organiseActions({ role: 'master' }, { isMember: false })).toEqual(['identify']);
  });
  it('bloque toute action sur un identifiant en double', () => {
    expect(organiseActions({ role: 'slave', conflict: true }, { isMember: false })).toEqual([]);
  });
});
