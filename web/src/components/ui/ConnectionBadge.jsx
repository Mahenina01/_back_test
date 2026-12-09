import React from 'react';

import Badge from './Badge';

// Vocabulaire unique des états de liaison (plateformes ONLINE et OFFLINE).
export const LINK_STATES = {
  online: { tone: 'ok', label: 'En ligne', description: 'Données reçues en temps réel.' },
  gateway_offline: { tone: 'crit', label: 'MASTER hors ligne', description: 'Le MASTER ne joint plus le serveur. Les couveuses continuent de réguler seules et enregistrent leurs mesures.' },
  module_offline: { tone: 'warn', label: 'Couveuse hors ligne', description: 'Le MASTER ne reçoit plus cette couveuse. Elle continue de réguler seule.' },
  no_device: { tone: 'idle', label: 'Non reliée', description: 'Cette couveuse n’est reliée à aucun MASTER synchronisé : organisez-la en local (Équipements).' },
  // Plateforme OFFLINE (liaison directe avec l'ESP32)
  local_ok: { tone: 'ok', label: 'Connecté', description: 'Module joint sur le réseau local.' },
  local_unreachable: { tone: 'crit', label: 'Injoignable', description: 'La couveuse ne répond pas sur le réseau local.' },
  local_connecting: { tone: 'idle', label: 'Connexion…', description: 'Recherche de la couveuse.' },
  unknown: { tone: 'idle', label: 'Inconnu', description: '' },
};

export function linkInfo(link) {
  return LINK_STATES[link] || LINK_STATES.unknown;
}

export default function ConnectionBadge({ link, size, className }) {
  const info = linkInfo(link);
  return (
    <Badge tone={info.tone} dot pulse={info.tone === 'ok'} size={size} className={className} title={info.description}>
      {info.label}
    </Badge>
  );
}
