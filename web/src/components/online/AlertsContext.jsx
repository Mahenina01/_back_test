import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { useAuth } from '../../hooks/useAuth';
import { apiClient } from '../../services/cloud/apiClient';

const AlertsContext = createContext({ alarms: [], active: [], refresh: () => {}, error: '' });

// Alarmes de tout le compte (cloche, badge de navigation, tableau de bord).
export function AlertsProvider({ children }) {
  const { user } = useAuth();
  const [alarms, setAlarms] = useState([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setAlarms(await apiClient.getAccountAlarms());
      setError('');
    } catch (err) {
      setError(err.message || 'Alarmes indisponibles.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!user) { setAlarms([]); return undefined; }
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [user, refresh]);

  const value = useMemo(() => ({
    alarms, active: alarms.filter((alarm) => alarm.active), refresh, error, loaded,
  }), [alarms, refresh, error, loaded]);
  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>;
}

export const useAlerts = () => useContext(AlertsContext);
