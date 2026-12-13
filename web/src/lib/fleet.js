// Regroupe les couveuses du compte par réseau : chaque MASTER suivi des SLAVES
// qu'il pilote (gateway_hardware_id de la SLAVE = hardware_id du MASTER).
// - networks : [{ master, slaves }] dans l'ordre du compte
// - orphans  : SLAVES dont le MASTER n'est pas dans le compte
// - unlinked : couveuses sans carte reliée (ou rôle à configurer)
const sameHw = (a, b) => Boolean(a && b) && String(a).toUpperCase() === String(b).toUpperCase();

export function groupByMaster(incubators = []) {
  const masters = incubators.filter((item) => item.device_role === 'master');
  const networks = masters.map((master) => ({
    master,
    slaves: incubators.filter((item) => item.device_role === 'slave' && sameHw(item.gateway_hardware_id, master.hardware_id)),
  }));
  const placed = new Set(networks.flatMap((network) => network.slaves.map((slave) => slave.id)));
  const orphans = incubators.filter((item) => item.device_role === 'slave' && !placed.has(item.id));
  const unlinked = incubators.filter((item) => item.device_role !== 'master' && item.device_role !== 'slave');
  return { networks, orphans, unlinked };
}

// Filtres du tableau de bord.
export const STATUS_FILTERS = {
  all: { label: 'Toutes', test: () => true },
  online: { label: 'En ligne', test: (item) => item.link === 'online' },
  offline: { label: 'Hors ligne', test: (item) => item.link === 'gateway_offline' || item.link === 'module_offline' },
  alerts: { label: 'Alertes', test: (item) => (item.active_alarms || 0) > 0 },
  running: { label: 'Incubation en cours', test: (item) => Boolean(item.cycle) },
};

export const ROLE_FILTERS = {
  all: { label: 'Tous', test: () => true },
  master: { label: 'MASTER', test: (item) => item.device_role === 'master' },
  slave: { label: 'SLAVE', test: (item) => item.device_role === 'slave' },
};

const normalize = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Recherche par nom ou numéro (INCUB-XXXXXX), sans tenir compte des accents ni de la casse.
export function matchesFilter(item, { query = '', status = 'all', role = 'all' } = {}) {
  if (!(STATUS_FILTERS[status] || STATUS_FILTERS.all).test(item)) return false;
  if (!(ROLE_FILTERS[role] || ROLE_FILTERS.all).test(item)) return false;
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hw = String(item.hardware_id ?? '').replace(/[^0-9a-f]/gi, '');
  const haystack = normalize(`${item.nom ?? item.name ?? ''} ${item.number ?? ''} ${hw.length >= 6 ? `incub-${hw.slice(-6)}` : ''}`);
  return words.every((word) => haystack.includes(word));
}

// Applique le filtre aux groupes. Un réseau reste visible si son MASTER ou une
// de ses SLAVES correspond ; masterShown dit si la carte du MASTER elle-même
// correspond (sinon seul son en-tête est affiché, pour situer les SLAVES).
// `master` : identifiant d'un MASTER pour n'afficher que son réseau ('' = tous).
// slavesHidden : les SLAVES sont masquées par le type choisi (MASTER seuls).
export function filterGroups({ networks, orphans, unlinked }, filter = {}) {
  const keep = (item) => matchesFilter(item, filter);
  const chosen = filter.master ? String(filter.master) : '';
  return {
    networks: networks
      .filter((network) => !chosen || String(network.master.id) === chosen)
      .map((network) => ({
        master: network.master,
        masterShown: keep(network.master),
        slaves: network.slaves.filter(keep),
        totalSlaves: network.slaves.length,
        slavesHidden: filter.role === 'master',
      }))
      .filter((network) => network.masterShown || network.slaves.length),
    orphans: chosen ? [] : orphans.filter(keep),
    unlinked: chosen ? [] : unlinked.filter(keep),
  };
}
