// Journal d'activité : phrases lisibles par l'utilisateur, sans nom interne.
// Utilisé par le serveur (texte enregistré) et par le site (traduction des
// entrées enregistrées avant ce changement, ex. « turning_motor : trigger »).

export const EVENT_TYPES = {
  cycle: 'Incubation',
  commande: 'Commande',
  consigne: 'Réglage',
  incubateur: 'Couveuse',
  module: 'Connexion',
  securite: 'Sécurité',
};

const SWITCHES = {
  pump: { on: 'Pompe à eau mise en marche', off: 'Pompe à eau arrêtée' },
  turning_motor: { trigger: 'Retournement des œufs lancé' },
  mixing_fan: { on: 'Ventilateur mis en marche', off: 'Ventilateur arrêté', auto: 'Ventilateur en mode automatique' },
  debug_led: { on: 'Voyant de la couveuse allumé', off: 'Voyant de la couveuse éteint' },
  turn_auto: { on: 'Retournement automatique activé', off: 'Retournement automatique désactivé' },
  phase_auto: { on: 'Phases automatiques activées', off: 'Phases automatiques désactivées' },
};

const decimal = (value) => String(value).replace('.', ',');

// Phrase d'une commande envoyée à une couveuse.
export function commandMessage(actuator, action) {
  const fixed = SWITCHES[actuator]?.[action];
  if (fixed) return fixed;
  switch (actuator) {
    case 'temp_setpoint': return `Température réglée à ${decimal(action)} °C`;
    case 'hum_setpoint': return `Humidité réglée à ${action} %`;
    case 'turn_interval': return `Retournement toutes les ${action} h`;
    case 'set_time': return 'Heure de la couveuse mise à jour';
    case 'reboot': return 'Redémarrage de la couveuse demandé';
    case 'factory_reset': return 'Remise à l’état d’usine de la couveuse demandée';
    case 'set_name': return `Nom de la couveuse changé en « ${action} »`;
    case 'hw_test': return `Test ${{ heater: 'du chauffage', fan: 'du ventilateur', humidifier: 'de l’humidificateur' }[action] ?? 'du matériel'} lancé`;
    case 'profile': return 'Profil d’incubation transmis à la couveuse';
    case 'profile_name': return `Profil « ${action} » sur la couveuse`;
    case 'cycle': return action === 'stop' ? 'Incubation arrêtée sur la couveuse' : 'Début de l’incubation transmis à la couveuse';
    default: return 'Commande envoyée à la couveuse';
  }
}

// Anciennes phrases techniques déjà enregistrées → phrase lisible.
const LEGACY = [
  [/^([a-z_]+) : (\S+)$/, (match) => commandMessage(match[1], match[2])],
  [/^MASTER connecté au Cloud$/, () => 'MASTER connecté à votre espace en ligne'],
  [/^Module\(s\) refusé\(s\).*\((\d+)\)$/, (match) => `${match[1]} couveuse(s) refusée(s) : déjà enregistrée(s) dans un autre compte`],
];

export function eventMessage(event) {
  const message = String(event?.message ?? '');
  for (const [pattern, render] of LEGACY) {
    const match = message.match(pattern);
    if (match) return render(match);
  }
  return message;
}

export function eventTypeLabel(type) {
  return EVENT_TYPES[type] ?? 'Activité';
}
