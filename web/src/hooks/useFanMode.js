import { useEffect, useState } from 'react';

// Mode du ventilateur envoyé par la couveuse (fan_mode : 0 auto, 1 marche, 2 arrêt).
const FAN_MODES = ['auto', 'on', 'off'];
export const fanModeOf = (reading) => FAN_MODES[reading?.fan_mode] ?? null;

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

export function useFanMode(reading, command) {
  const [wanted, setWanted] = useState(null);
  const reported = fanModeOf(reading);
  const { value, keep } = fanDisplay(reported, wanted, command?.status);
  useEffect(() => {
    if (wanted && !keep) setWanted(null);
  }, [wanted, keep]);
  return { value, choose: (mode) => setWanted({ mode, before: reported }) };
}
