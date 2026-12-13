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
