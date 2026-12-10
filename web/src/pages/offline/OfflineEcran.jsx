import React, { useMemo } from 'react';

import { Link, useNavigate } from 'react-router-dom';

import TftPanel from '../../components/tft/TftPanel';
import {
  Button, Card, EmptyState, PageHeader,
} from '../../components/ui';
import { useLocal, useLocalCommands } from '../../services/local/LocalContext';
import ModulePicker from './ModulePicker';
import { useSelectedModule } from './useSelectedModule';

const pad2 = (value) => String(value).padStart(2, '0');
const when = (ms) => { const d = new Date(ms); return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}  ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

// Mode écran (hors ligne) : l'écran tactile de la couveuse, sur le téléphone.
export default function OfflineEcran() {
  const navigate = useNavigate();
  const { module, modules, select } = useSelectedModule();
  const { alerts, info } = useLocal();
  const { commands, send } = useLocalCommands(module?.uid);

  const alarms = useMemo(() => (alerts || [])
    .filter((alert) => alert.uid === module?.uid)
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((alert) => ({ id: alert.id, label: alert.message, when: when(alert.startedAt), active: !alert.endedAt })), [alerts, module?.uid]);

  if (!module) {
    return <Card><EmptyState title="Aucune couveuse" description="Connectez-vous au MASTER pour afficher l’écran d’une couveuse." action={<Button as={Link} to="/offline/connexion" variant="primary">Connexion au MASTER</Button>} /></Card>;
  }
  const isMaster = module.device_role === 'master';
  return (
    <div className="space-y-6">
      <PageHeader title="Écran de la couveuse" description={`« ${module.nom} » : le même écran que sur la couveuse, à toucher du doigt.`}
        actions={modules.length > 1 ? <ModulePicker modules={modules} value={module.uid} onChange={select} /> : null} />
      <TftPanel
        reading={module.latest}
        readingAt={module.latest?.recorded_at}
        commands={commands}
        send={send}
        alarms={alarms}
        info={{ fw: module.fw, role: module.device_role, number: module.number, name: module.nom }}
        apOn={isMaster ? info?.ap?.on : undefined}
        apName={isMaster ? info?.ap?.ssid : undefined}
        online={isMaster ? Boolean(info?.wifi?.connected) : false}
        onOpenNetwork={() => navigate('/offline/reseau')}
        readOnly={module.link !== 'local_ok'}
        readOnlyReason="Couveuse injoignable : l’écran montre la dernière mesure reçue, les touches n’envoient rien."
      />
    </div>
  );
}
