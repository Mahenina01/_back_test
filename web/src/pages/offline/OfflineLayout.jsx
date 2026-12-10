import React from 'react';

import {
  Activity, ArrowLeftRight, Bell, Cpu, Egg, Globe, LayoutDashboard, LineChart, MonitorSmartphone, PlusCircle, Settings, Wifi, Wrench,
} from 'lucide-react';

import { useNavigate } from 'react-router-dom';

import AppShell from '../../components/shell/AppShell';
import TopbarSearch from '../../components/shell/TopbarSearch';
import { Button, ConnectionBadge, Select } from '../../components/ui';
import { platform } from '../../platform';
import { useLocal } from '../../services/local/LocalContext';

function buildNav(activeAlerts) {
  return [
    {
      label: 'Supervision locale',
      items: [
        { path: '/offline/dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard, mobile: true },
        { path: '/offline/couveuses', label: 'Mes couveuses', shortLabel: 'Couveuses', icon: Egg, mobile: true },
        { path: '/offline/supervision', label: 'Supervision et pilotage', shortLabel: 'Direct', icon: Activity, mobile: true },
        { path: '/offline/ecran', label: 'Écran de la couveuse', shortLabel: 'Écran', icon: MonitorSmartphone },
        { path: '/offline/historique', label: 'Historique local', icon: LineChart },
        { path: '/offline/alertes', label: 'Alertes', icon: Bell, badge: activeAlerts || undefined, mobile: true },
      ],
    },
    {
      label: 'Configuration',
      items: [
        { path: '/offline/ajout', label: 'Ajouter une couveuse', icon: PlusCircle },
        { path: '/offline/connexion', label: 'Connexion au MASTER', icon: Wifi },
        { path: '/offline/reseau', label: 'Mode en ligne et Wi-Fi', icon: Globe },
        { path: '/offline/equipements', label: 'Équipements', icon: Cpu },
        { path: '/offline/systeme', label: 'Système', icon: Wrench },
        { path: '/offline/parametres', label: 'Paramètres', icon: Settings },
      ],
    },
  ];
}

// Choix du MASTER affiché quand plusieurs sont enregistrés sur cet appareil.
function MasterSwitcher() {
  const {
    masters, masterUid, selectMaster,
  } = useLocal();
  const named = masters.filter((item) => item.uid);
  if (named.length < 2) {
    const current = named.find((item) => item.uid === masterUid);
    return (
      <span className="hidden items-center gap-2 text-caption text-ink-soft md:inline-flex">
        MASTER <span className="text-ink">{current?.name || '…'}</span>
      </span>
    );
  }
  return (
    <label className="hidden items-center gap-2 text-caption text-ink-soft md:inline-flex">
      MASTER
      <Select className="h-8 min-w-[9rem] py-0 text-caption" aria-label="MASTER" value={masterUid ?? ''} onChange={selectMaster}
        options={named.map((item) => ({ value: item.uid, label: item.name || 'MASTER' }))} />
    </label>
  );
}

export default function OfflineLayout() {
  const {
    connection, activeAlerts, storageError, modules,
  } = useLocal();
  const navigate = useNavigate();
  const navGroups = buildNav(activeAlerts.length);
  const reachable = connection === 'local_ok' ? modules.filter((module) => module.link === 'local_ok').length : 0;
  return (
    <AppShell
      navGroups={navGroups}
      subtitle="Hors ligne, sur place"
      topbarActions={(
        <>
          <MasterSwitcher />
          {modules.length > 0 ? (
            <span
              className={`mr-1 hidden items-center gap-1.5 text-caption font-medium md:inline-flex ${reachable === modules.length ? 'text-ok' : reachable ? 'text-warn' : 'text-crit'}`}
              title="Couveuses qui répondent sur le réseau local"
            >
              <span className={`status-dot ${reachable === modules.length ? 'bg-ok' : reachable ? 'bg-warn' : 'bg-crit'}`} />
              <span className="num">{reachable}/{modules.length}</span> joignables
            </span>
          ) : <ConnectionBadge link={connection} size="sm" />}
          <TopbarSearch
            navGroups={navGroups}
            couveuses={modules.map((module) => ({
              id: module.uid,
              name: module.nom,
              number: module.number,
              open: () => navigate(`/offline/supervision?module=${module.uid}`),
            }))}
          />
          <Button variant="ghost" size="sm" icon={ArrowLeftRight} onClick={() => platform.openModeSelection()} aria-label="Changer de plateforme">
            <span className="hidden lg:inline">Changer de plateforme</span>
          </Button>
        </>
      )}
      sidebarBottom={({ collapsed }) => (
        <button type="button" onClick={() => platform.openModeSelection()}
          className="flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-body text-ink-soft hover:bg-surface-muted hover:text-ink"
          title={collapsed ? 'Changer de plateforme' : undefined}>
          <ArrowLeftRight className="h-[18px] w-[18px] flex-shrink-0" aria-hidden="true" />
          {!collapsed && <span>Changer de plateforme</span>}
        </button>
      )}
      banner={(
        <>
          <div className="border-b border-info/20 bg-info-soft px-4 py-1.5 text-center text-caption font-medium text-info">
            Mode local : aucune donnée n’est envoyée sur Internet. Les mesures sont conservées sur cet appareil.
          </div>
          {storageError && (
            <div role="alert" className="border-b border-crit/30 bg-crit-soft px-4 py-1.5 text-center text-caption font-medium text-crit">
              Stockage local indisponible : {storageError}
            </div>
          )}
        </>
      )}
    />
  );
}
