import React, { useEffect, useMemo, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import TftPanel from '../../components/tft/TftPanel';
import { Card, EmptyState, PageHeader } from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { useLiveData } from '../../context/LiveDataContext';
import { useCommands } from '../../hooks/useCommands';
import { displayNumber } from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';

const pad2 = (value) => String(value).padStart(2, '0');
const when = (value) => { const d = new Date(value); return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}  ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

// Mode écran (en ligne) : l'écran tactile de la couveuse, à distance.
export default function Ecran() {
  const navigate = useNavigate();
  const { selectedIncubator, selectedIncubatorId } = useIncubator();
  const { derniereMesure } = useLiveData();
  const { commands, send } = useCommands(selectedIncubatorId);
  const [details, setDetails] = useState(null);
  const [alarms, setAlarms] = useState([]);
  const [cycle, setCycle] = useState(null);
  const [profiles, setProfiles] = useState(null);
  useEffect(() => { apiClient.getProfiles().then(setProfiles).catch(() => setProfiles(null)); }, []);

  useEffect(() => {
    if (!selectedIncubatorId) return undefined;
    let alive = true;
    const load = () => Promise.all([
      apiClient.getIncubator(selectedIncubatorId).catch(() => null),
      apiClient.getIncubatorAlarms(selectedIncubatorId).catch(() => []),
      apiClient.getCycle(selectedIncubatorId).catch(() => null),
    ]).then(([incubator, list, current]) => {
      if (!alive) return;
      setDetails(incubator);
      setAlarms(list);
      setCycle(current?.cycle ? {
        day: current.current_day, total: current.total_days, species: current.species_profile?.name ?? current.species_profile?.nom,
      } : null);
    });
    load();
    const timer = setInterval(load, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [selectedIncubatorId]);

  const reading = derniereMesure?.data || details?.data || null;
  const list = useMemo(() => alarms
    .slice()
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .map((alarm) => ({ id: alarm.id, label: alarm.message, when: when(alarm.timestamp), active: alarm.active })), [alarms]);

  if (!selectedIncubator) return <Card><EmptyState title="Aucune couveuse sélectionnée" /></Card>;
  const link = selectedIncubator.link;
  return (
    <div className="space-y-6">
      <PageHeader title="Écran de la couveuse" description={`« ${selectedIncubator.nom} » : le même écran que sur la couveuse, à distance.`} />
      <TftPanel
        reading={reading}
        readingAt={reading?.timestamp}
        commands={commands}
        send={send}
        alarms={list}
        cycle={cycle}
        profiles={profiles}
        info={{
          fw: selectedIncubator.fw_version, role: selectedIncubator.device_role,
          number: displayNumber(selectedIncubator.hardware_id, selectedIncubator.id), name: selectedIncubator.nom,
        }}
        online={link === 'online'}
        onOpenNetwork={() => navigate('/parametres')}
        readOnly={link !== 'online'}
        readOnlyReason="Couveuse injoignable pour le moment : l’écran montre la dernière mesure reçue, les touches n’envoient rien."
      />
    </div>
  );
}
