import React, { useEffect, useState } from 'react';

import {
  ArrowLeftRight, Database, Download, MonitorSmartphone, Trash2,
} from 'lucide-react';

import {
  Button, Card, ConfirmDialog, notify, PageHeader, Toggle,
} from '../../components/ui';
import { platform } from '../../platform';
import { useLocal } from '../../services/local/LocalContext';
import { localDb, RETENTION_DAYS } from '../../services/storage/localDb';

const KIND_LABELS = { electron: 'Logiciel Desktop', android: 'Application Android', 'app-preview': 'Aperçu navigateur', web: 'Navigateur' };

export default function OfflineParametres() {
  const { modules, alerts, clearLocalData } = useLocal();
  const [usage, setUsage] = useState(null);
  const [count, setCount] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [autoOpen, setAutoOpen] = useState(platform.getAutoOpen());

  const refresh = () => {
    localDb.usage().then(setUsage);
    localDb.countReadings().then(setCount).catch(() => setCount(null));
  };
  useEffect(refresh, []);

  const exportData = async () => {
    try {
      const data = await localDb.exportAll();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      Object.assign(document.createElement('a'), { href: url, download: `couveuse_donnees_locales_${new Date().toISOString().slice(0, 10)}.json` }).click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notify.error('Export impossible', error.message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Paramètres" description="Réglages de cette application locale. Les réglages des couveuses se font depuis Supervision et pilotage." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Données enregistrées sur cet appareil" icon={Database}>
          <dl className="divide-y divide-line text-body">
            <div className="flex justify-between py-2.5"><dt className="text-ink-soft">Couveuses connues</dt><dd className="num">{modules.length}</dd></div>
            <div className="flex justify-between py-2.5"><dt className="text-ink-soft">Mesures</dt><dd className="num">{count ?? '—'}</dd></div>
            <div className="flex justify-between py-2.5"><dt className="text-ink-soft">Alertes</dt><dd className="num">{alerts.length}</dd></div>
            <div className="flex justify-between py-2.5"><dt className="text-ink-soft">Conservation</dt><dd>{RETENTION_DAYS} jours</dd></div>
            <div className="flex justify-between py-2.5"><dt className="text-ink-soft">Espace utilisé</dt><dd className="num">{usage?.usage ? `${(usage.usage / 1048576).toFixed(1)} Mo` : '—'}</dd></div>
          </dl>
          <p className="mt-3 text-caption text-ink-soft">Ces données ne sont jamais envoyées au Cloud automatiquement. Le Cloud reçoit les mesures par le MASTER lui-même, avec ses propres identifiants.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button icon={Download} onClick={exportData}>Exporter (JSON)</Button>
            <Button variant="danger-ghost" icon={Trash2} onClick={() => setConfirmClear(true)}>Effacer les données locales</Button>
          </div>
        </Card>

        <Card title="Plateforme" icon={MonitorSmartphone}>
          <dl className="divide-y divide-line text-body">
            <div className="flex justify-between py-2.5"><dt className="text-ink-soft">Application</dt><dd>{KIND_LABELS[platform.kind] ?? platform.kind}</dd></div>
            <div className="flex justify-between py-2.5"><dt className="text-ink-soft">Mode actuel</dt><dd>OFFLINE (local)</dd></div>
            <div className="flex justify-between py-2.5"><dt className="text-ink-soft">Version</dt><dd className="num">{platform.version}</dd></div>
          </dl>
          <div className="mt-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-body font-medium text-ink">Ouvrir directement le dernier mode</p>
              <p className="text-caption text-ink-soft">Sinon, la page de choix s’affiche à chaque démarrage.</p>
            </div>
            <Toggle label="Ouvrir directement le dernier mode" checked={autoOpen} onChange={(next) => { platform.setAutoOpen(next); setAutoOpen(next); }} />
          </div>
          <Button className="mt-4" icon={ArrowLeftRight} onClick={() => platform.openModeSelection()}>Changer de plateforme</Button>
        </Card>
      </div>

      <ConfirmDialog open={confirmClear} onClose={() => setConfirmClear(false)} confirmLabel="Effacer"
        title="Effacer les données locales ?"
        message="Les noms, mesures et alertes enregistrés sur cet appareil seront supprimés. Les couveuses, leur firmware, leurs réglages et le compte Cloud ne sont pas modifiés."
        onConfirm={async () => { setConfirmClear(false); await clearLocalData(); refresh(); notify.success('Données locales effacées'); }} />
    </div>
  );
}
