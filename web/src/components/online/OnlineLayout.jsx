import React from 'react';

import {
  Activity, ArrowLeftRight, Bell, BookOpen, Egg, LayoutDashboard, LineChart, MonitorSmartphone, Router, Settings, SlidersHorizontal, UserRound,
} from 'lucide-react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';

import { useIncubator } from '../../context/IncubatorContext';
import { useAuth } from '../../hooks/useAuth';
import { displayNumber } from '../../lib/format';
import { platform } from '../../platform';
import AppShell from '../shell/AppShell';
import TopbarSearch from '../shell/TopbarSearch';
import Spinner from '../ui/Spinner';
import { AlertsProvider, useAlerts } from './AlertsContext';
import IncubatorSwitcher from './IncubatorSwitcher';
import NotificationsMenu from './NotificationsMenu';
import UserMenu from './UserMenu';

const USE_MOCKS = import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true';

// Pages dont le contenu dépend de la couveuse sélectionnée.
const CONTEXT_PAGES = ['/supervision', '/ecran', '/historique', '/commandes', '/parametres'];

function buildNav(activeAlerts) {
  return [
    {
      label: 'Supervision',
      items: [
        { path: '/dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard, mobile: true },
        { path: '/couveuses', label: 'Mes couveuses', shortLabel: 'Couveuses', icon: Egg, mobile: true },
        { path: '/supervision', label: 'Supervision en direct', shortLabel: 'Direct', icon: Activity, mobile: true },
        { path: '/ecran', label: 'Écran de la couveuse', shortLabel: 'Écran', icon: MonitorSmartphone },
        { path: '/historique', label: 'Historique', icon: LineChart },
        { path: '/alertes', label: 'Alertes', icon: Bell, badge: activeAlerts || undefined, mobile: true },
      ],
    },
    {
      label: 'Pilotage',
      items: [
        { path: '/commandes', label: 'Commandes', icon: SlidersHorizontal },
        { path: '/profils', label: "Profils d'incubation", icon: BookOpen },
      ],
    },
    {
      label: 'Administration',
      items: [
        { path: '/equipements', label: 'Équipements', icon: Router },
        { path: '/parametres', label: 'Paramètres', icon: Settings },
        { path: '/profil', label: 'Mon profil', icon: UserRound },
      ],
    },
  ];
}

function Shell() {
  const { active } = useAlerts();
  const { incubators, selectIncubator } = useIncubator();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const showContext = CONTEXT_PAGES.some((path) => pathname.startsWith(path));
  const online = incubators.filter((incubator) => incubator.link === 'online').length;
  const navGroups = buildNav(active.length);
  return (
    <AppShell
      navGroups={navGroups}
      subtitle="Plateforme en ligne"
      topbarContext={showContext ? <IncubatorSwitcher /> : null}
      topbarActions={(
        <>
          {incubators.length > 0 && (
            <span
              className={`mr-2 hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-medium md:inline-flex ${online === incubators.length ? 'bg-ok-soft text-ok' : online ? 'bg-warn-soft text-warn' : 'bg-crit-soft text-crit'}`}
              title="Couveuses dont les données arrivent en temps réel"
            >
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${online === incubators.length ? 'bg-ok' : online ? 'bg-warn' : 'bg-crit'}`} />
                <span className={`relative inline-flex h-2 w-2 rounded-full ${online === incubators.length ? 'bg-ok' : online ? 'bg-warn' : 'bg-crit'}`} />
              </span>
              <span className="num">{online}/{incubators.length}</span> en ligne
            </span>
          )}
          <NotificationsMenu />
          <TopbarSearch
            navGroups={navGroups}
            couveuses={incubators.map((incubator) => ({
              id: incubator.id,
              name: incubator.nom,
              number: displayNumber(incubator.hardware_id, incubator.id),
              open: () => { selectIncubator(incubator.id); navigate('/supervision'); },
            }))}
          />
          <UserMenu />
        </>
      )}
      sidebarBottom={platform.isShell ? ({ collapsed }) => (
        <button
          type="button"
          onClick={() => platform.openModeSelection()}
          className="flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-body text-ink-soft hover:bg-surface-muted hover:text-ink"
          title={collapsed ? 'Changer de mode' : undefined}
        >
          <ArrowLeftRight className="h-[18px] w-[18px] flex-shrink-0" aria-hidden="true" />
          {!collapsed && <span>Changer de mode</span>}
        </button>
      ) : undefined}
      banner={USE_MOCKS ? (
        <div className="border-b border-warn/30 bg-warn-soft px-4 py-1.5 text-center text-caption font-medium text-warn">
          Mode démonstration : données fictives générées dans le navigateur
        </div>
      ) : null}
    />
  );
}

export default function OnlineLayout() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner label="Chargement de la session…" className="min-h-dvh" />;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <AlertsProvider>
      <Shell />
    </AlertsProvider>
  );
}
