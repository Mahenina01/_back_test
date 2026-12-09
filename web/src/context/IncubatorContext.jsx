import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';

import { apiClient } from '../services/cloud/apiClient';
import { useAuth } from '../hooks/useAuth';

const IncubatorContext = createContext(null);

export function IncubatorProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const [incubators, setIncubators] = useState([]);
  const [selectedIncubatorId, setSelectedIncubatorId] = useState(null);
  const [selectedIncubator, setSelectedIncubator] = useState(null);
  const [loading, setLoading] = useState(true);

  // silent : actualisation périodique sans écran de chargement.
  const loadIncubators = async (preferredId = null, { silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiClient.getIncubators();
      setIncubators(data || []);
      
      const savedId = localStorage.getItem('selectedIncubatorId');
      let defaultId = preferredId || savedId;
      
      const exists = data.some(inc => String(inc.id) === String(defaultId));
      if (!exists && data.length > 0) {
        defaultId = data[0].id;
      }
      
      if (defaultId) {
        const found = data.find(inc => String(inc.id) === String(defaultId));
        if (found) {
          setSelectedIncubatorId(found.id);
          setSelectedIncubator(found);
          localStorage.setItem('selectedIncubatorId', String(found.id));
        }
      } else {
        setSelectedIncubatorId(null);
        setSelectedIncubator(null);
        localStorage.removeItem('selectedIncubatorId');
      }
      return data;
    } catch (err) {
      console.error('Erreur chargement des couveuses:', err);
      if (silent) return incubators;
      setIncubators([]);
      setSelectedIncubatorId(null);
      setSelectedIncubator(null);
      localStorage.removeItem('selectedIncubatorId');
      return [];
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const refreshIncubators = useCallback(
    () => loadIncubators(localStorage.getItem('selectedIncubatorId'), { silent: true }),
    [],
  );

  // États de liaison et dernières mesures du parc rafraîchis toutes les 15 s.
  useEffect(() => {
    if (!user) return undefined;
    const timer = setInterval(refreshIncubators, 15000);
    return () => clearInterval(timer);
  }, [user, refreshIncubators]);

  useEffect(() => {
    if (authLoading) return;
    if (user) {
      loadIncubators();
      return;
    }

    setIncubators([]);
    setSelectedIncubatorId(null);
    setSelectedIncubator(null);
    localStorage.removeItem('selectedIncubatorId');
    setLoading(false);
  }, [authLoading, user?.id]);

  const selectIncubator = (id) => {
    const found = incubators.find(inc => String(inc.id) === String(id));
    if (!found) return;
    
    setSelectedIncubatorId(found.id);
    localStorage.setItem('selectedIncubatorId', String(found.id));
    
    setSelectedIncubator(found || null);
  };

  const value = {
    incubators,
    selectedIncubatorId,
    selectedIncubator,
    selectIncubator,
    loadIncubators,
    refreshIncubators,
    loading,
  };

  return (
    <IncubatorContext.Provider value={value}>
      {children}
    </IncubatorContext.Provider>
  );
}

export function useIncubator() {
  const context = useContext(IncubatorContext);
  if (!context) {
    throw new Error('useIncubator must be used within IncubatorProvider');
  }
  return context;
}