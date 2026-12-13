import { useEffect, useState } from 'react';

// Mode du ventilateur envoyé par la couveuse (fan_mode : 0 auto, 1 marche, 2 arrêt).
const FAN_MODES = ['auto', 'on', 'off'];
export const fanModeOf = (reading) => FAN_MODES[reading?.fan_mode] ?? null;

// Dernier mode confirmé dans un historique de commandes (le plus récent en premier).
export function lastFanCommand(history) {
  const last = (history || []).find((row) => row.actuator === 'mixing_fan' && row.status === 'acknowledged');
  return FAN_MODES.includes(last?.action) ? last.action : null;
}

// Bouton actif à afficher. `wanted` = { mode demandé, mode signalé au moment de la demande }.
// Le mode demandé reste affiché jusqu'à ce que la couveuse le confirme dans ses
// mesures ; il est abandonné si la commande échoue ou si la couveuse signale un
// autre changement (réglé sur l'écran tactile, par exemple).
export function fanDisplay(reported, wanted, commandStatus) {
  if (!wanted) return { value: reported, keep: false };
  const failed = commandStatus === 'failed' || commandStatus === 'expired';
  const confirmed = reported === wanted.mode;
  const changedElsewhere = reported !== wanted.before && !confirmed;
  if (failed || confirmed || changedElsewhere) return { value: reported, keep: false };
  return { value: wanted.mode, keep: true };
}

const readStored = (key) => {
  try { return key ? localStorage.getItem(key) : null; } catch { return null; }
};

// Mode affiché : celui que signale la couveuse ; à défaut (couveuse qui ne
// l'envoie pas encore), le dernier mode confirmé : `fallback` (historique du
// serveur) puis celui gardé sur cet appareil (`storageKey`).
export function useFanMode(reading, command, { storageKey, fallback = null } = {}) {
  const [wanted, setWanted] = useState(null);
  const [stored, setStored] = useState(() => readStored(storageKey));
  const reported = fanModeOf(reading);
  const { value, keep } = fanDisplay(reported, wanted, command?.status);

  useEffect(() => { setStored(readStored(storageKey)); }, [storageKey]);
  useEffect(() => {
    if (wanted && command?.status === 'acknowledged') {
      setStored(wanted.mode);
      try { if (storageKey) localStorage.setItem(storageKey, wanted.mode); } catch { /* stockage indisponible */ }
    }
  }, [wanted, command?.status, storageKey]);
  useEffect(() => {
    if (wanted && !keep) setWanted(null);
  }, [wanted, keep]);

  const known = value ?? fallback ?? (FAN_MODES.includes(stored) ? stored : null);
  return { value: known, choose: (mode) => setWanted({ mode, before: reported }) };
}
