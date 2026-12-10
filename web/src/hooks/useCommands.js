import { useCallback, useEffect, useRef, useState } from 'react';

import { notify } from '../components/ui/toast';
import { apiClient, COMMAND_STATUS_LABELS } from '../services/cloud/apiClient';

const USE_MOCKS = import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true';

// Envoi d'une commande et suivi de ses états réels jusqu'à la confirmation du
// module. L'interface n'affiche jamais une commande comme exécutée avant
// l'état « acknowledged » renvoyé par le module.
export function useCommands(incubatorId) {
  const [commands, setCommands] = useState({});
  const timers = useRef({});
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);

  const update = (key, value) => setCommands((current) => ({ ...current, [key]: value }));
  const clearLater = (key, delay) => {
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => update(key, undefined), delay);
  };

  const send = useCallback(async (key, actuator, action, { label = 'Commande', timeoutMs } = {}) => {
    if (!incubatorId) throw new Error('Aucune couveuse sélectionnée.');
    clearTimeout(timers.current[key]);
    update(key, { status: 'pending', label });
    try {
      const created = await apiClient.postCommand(incubatorId, actuator, action);
      const final = USE_MOCKS ? { ...created, status: 'acknowledged' } : await apiClient.waitForCommand(incubatorId, created, {
        ...(timeoutMs ? { timeoutMs } : null),
        onProgress: (current) => update(key, { status: current.status, label, detail: current.status_detail }),
      });
      update(key, { status: 'acknowledged', label });
      notify.success(`${label} : exécutée`, 'Confirmée par le module.');
      clearLater(key, 5000);
      return final;
    } catch (error) {
      update(key, { status: 'failed', label, error: error.message });
      notify.error(`${label} : non confirmée`, error.message);
      clearLater(key, 12000);
      throw error;
    }
  }, [incubatorId]);

  const isBusy = (key) => {
    const status = commands[key]?.status;
    return Boolean(status && !['acknowledged', 'failed', 'expired'].includes(status));
  };

  return { commands, send, isBusy };
}

export const commandStatusLabel = (status) => COMMAND_STATUS_LABELS[status] ?? status;
