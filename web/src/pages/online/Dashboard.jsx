import React, { useEffect, useState } from 'react';

import {
  Activity, AlertTriangle, Bell, CheckCircle2, Egg, History, Plus, Router, WifiOff,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { useAlerts } from '../../components/online/AlertsContext';
import IncubatorCard from '../../components/online/IncubatorCard';
import {
  Badge, Button, Card, EmptyState, PageHeader, Skeleton,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { useAuth } from '../../hooks/useAuth';
import { cx, formatRelative } from '../../lib/format';
import { severityInfo } from '../../lib/severity';
import { apiClient } from '../../services/cloud/apiClient';
import { eventMessage, eventTypeLabel } from '../../lib/activity';

function Kpi({ label, value, icon: Icon, tone = 'idle', hint, to }) {
  const tones = {
    brand: 'text-brand-strong bg-brand-soft/70',
    ok: 'text-ok bg-ok-soft',
    warn: 'text-warn bg-warn-soft',
    crit: 'text-crit bg-crit-soft',
    idle: 'text-ink-soft bg-surface-muted',
  };
  const content = (
    <>
      <div className="flex items-center justify-between">
        <p className="text-body font-medium text-ink">{label}</p>
        <span className={cx('flex h-9 w-9 items-center justify-center rounded-control', tones[tone])}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
        </span>
      </div>
      <p className="num mt-3 text-metric text-ink">{value}</p>
      <p className="mt-1 truncate text-caption text-ink-soft">{hint}</p>
    </>
  );
  const className = 'block rounded-card border border-line bg-surface p-4 shadow-card sm:p-5';
  return to ? <Link to={to} className={cx(className, 'transition-colors hover:border-line-strong')}>{content}</Link> : <div className={className}>{content}</div>;
}


function Onboarding() {
  const steps = [
    { icon: Egg, title: 'Ajoutez vos couveuses', text: 'Avec le numéro de chaque couveuse en ligne.', to: '/couveuses?ajout=1', action: 'Ajouter une couveuse' },
    { icon: Router, title: 'Enregistrez le MASTER', text: 'Sa clé le relie à votre compte.', to: '/equipements', action: 'Ouvrir Équipements' },
    { icon: Activity, title: 'Associez les modules', text: 'Chaque SLAVE à sa couveuse.', to: '/equipements', action: 'Associer' },
  ];
  return (
    <Card>
      <EmptyState icon={Egg} title="Bienvenue sur Smart Incubator" description="Trois étapes pour superviser vos couveuses depuis n'importe où." />
      <ol className="grid gap-3 md:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className="rounded-card border border-line p-4">
            <p className="flex items-center gap-2 text-body font-semibold text-ink">
              <span className="num flex h-6 w-6 items-center justify-center rounded-full bg-brand-soft text-caption text-brand-ink">{index + 1}</span>
              {step.title}
            </p>
            <p className="mt-1 text-body text-ink-soft">{step.text}</p>
            <Link to={step.to} className="mt-3 inline-block text-body font-medium text-brand-ink underline-offset-2 hover:underline">{step.action} →</Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { incubators, loading, selectIncubator } = useIncubator();
  const { active: activeAlarms, loaded: alarmsLoaded } = useAlerts();
  const navigate = useNavigate();
  const [events, setEvents] = useState(null);
  const [trends, setTrends] = useState({});
  const ids = incubators.map((incubator) => incubator.id).join(',');

  useEffect(() => {
    let alive = true;
    const load = () => apiClient.getAccountEvents()
      .then((data) => { if (alive) setEvents(data); })
      .catch(() => { if (alive) setEvents([]); });
    load();
    const timer = setInterval(load, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  // Petites courbes des cartes : tendance des dernières heures, rafraîchie toutes les 5 min.
  useEffect(() => {
    if (!ids) return undefined;
    let alive = true;
    const load = () => ids.split(',').forEach((id) => {
      apiClient.getIncubatorTrend(id)
        .then((points) => { if (alive) setTrends((current) => ({ ...current, [id]: points })); })
        .catch(() => {});
    });
    load();
    const timer = setInterval(load, 300000);
    return () => { alive = false; clearInterval(timer); };
  }, [ids]);

  const total = incubators.length;
  const online = incubators.filter((incubator) => incubator.link === 'online').length;
  const disconnected = incubators.filter((incubator) => incubator.link === 'gateway_offline' || incubator.link === 'module_offline');
  const withoutModule = incubators.filter((incubator) => incubator.link === 'no_device').length;
  const running = incubators.filter((incubator) => incubator.cycle).length;
  const firstName = user?.name?.split(' ')[0];

  const open = (incubator) => { selectIncubator(incubator.id); navigate('/supervision'); };

  return (
    <div className="space-y-6">
      <PageHeader
        title={firstName ? `Bonjour ${firstName}` : 'Tableau de bord'}
        description={total ? `Vue d'ensemble de vos ${total} couveuse${total > 1 ? 's' : ''}, actualisée automatiquement.` : 'Vue d’ensemble de votre élevage.'}
        actions={<Button as={Link} to="/couveuses?ajout=1" variant="primary" icon={Plus}>Ajouter une couveuse</Button>}
      />

      {loading && !total ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-[7.5rem]" />)}</div>
      ) : !total ? <Onboarding /> : (
        <>
          <section aria-label="Indicateurs clés" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Kpi label="Couveuses" value={total} icon={Egg} tone="brand" hint={running ? `${running} incubation${running > 1 ? 's' : ''} en cours` : 'Aucune incubation en cours'} to="/couveuses" />
            <Kpi label="En ligne" value={online} icon={CheckCircle2} tone={online === total ? 'ok' : online ? 'warn' : 'crit'} hint={online === total ? 'Toutes les données arrivent' : `${total - online} sans données temps réel`} />
            <Kpi label="Hors ligne" value={disconnected.length} icon={WifiOff} tone={disconnected.length ? 'crit' : 'idle'} hint={disconnected.length ? disconnected.map((incubator) => incubator.nom).join(', ') : withoutModule ? `${withoutModule} sans module associé` : 'Aucune coupure'} to={disconnected.length ? '/equipements' : undefined} />
            <Kpi label="Alertes actives" value={alarmsLoaded ? activeAlarms.length : '…'} icon={Bell} tone={activeAlarms.length ? 'crit' : 'idle'} hint={activeAlarms.length ? 'À traiter' : 'Tout est normal'} to="/alertes" />
          </section>

          {disconnected.length > 0 && (
            <div className="flex items-start gap-3 rounded-card border border-warn/30 bg-warn-soft px-4 py-3 text-body">
              <WifiOff className="mt-0.5 h-5 w-5 flex-shrink-0 text-warn" aria-hidden="true" />
              <p className="text-ink">
                <span className="font-semibold">Liaison interrompue avec {disconnected.length} couveuse{disconnected.length > 1 ? 's' : ''}.</span>{' '}
                <span className="text-ink-soft">Elles continuent de réguler seules et enregistrent leurs mesures ; tout sera transmis au retour de la liaison.</span>
              </p>
            </div>
          )}

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <section aria-labelledby="fleet-title">
              <div className="mb-3 flex items-center justify-between">
                <h2 id="fleet-title" className="text-title text-ink">Mes couveuses</h2>
                <Link to="/couveuses" className="text-body font-medium text-ink-soft hover:text-ink">Tout gérer</Link>
              </div>
              {/* Une seule couveuse : pleine largeur ; plusieurs : côte à côte si la place le permet. */}
              <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,34rem),1fr))]">
                {incubators.map((incubator) => (
                  <IncubatorCard key={incubator.id} incubator={incubator} trend={trends[incubator.id]} onOpen={() => open(incubator)} />
                ))}
              </div>
            </section>

            <aside className="space-y-6">
              <Card title="Alertes actives" icon={AlertTriangle} padding="none" actions={<Link to="/alertes" className="text-caption font-medium text-ink-soft hover:text-ink">Tout voir</Link>}>
                {activeAlarms.length === 0 ? (
                  <div className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
                    <p className="text-body text-ink-soft">Aucune alerte active.</p>
                    <Badge tone="ok" className="mt-2">Tout fonctionne normalement</Badge>
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {activeAlarms.slice(0, 5).map((alarm) => (
                      <li key={alarm.id} className="px-4 py-3 sm:px-5">
                        <p className="text-body font-medium text-ink">{alarm.message}</p>
                        <p className="mt-0.5 flex items-center gap-2 text-caption text-ink-soft">
                          <Badge tone={severityInfo(alarm.severity).tone} size="sm">{severityInfo(alarm.severity).label}</Badge>
                          {alarm.incubator_name} · {formatRelative(alarm.triggered_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card title="Activité récente" icon={History} padding="none">
                {events === null ? (
                  <div className="space-y-2 p-5"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /></div>
                ) : events.length === 0 ? (
                  <p className="px-4 py-4 text-body text-ink-soft sm:px-5">Aucune activité enregistrée.</p>
                ) : (
                  <ol className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
                    {events.slice(0, 8).map((event, index, list) => (
                      <li key={event.id} className="relative pb-4 pl-5 last:pb-0">
                        {index < list.length - 1 && <span className="absolute bottom-0 left-[4px] top-3 w-px bg-line" aria-hidden="true" />}
                        <span className="absolute left-0 top-[7px] h-[9px] w-[9px] rounded-full border-2 border-surface bg-line-strong ring-1 ring-line-strong" aria-hidden="true" />
                        <p className="text-body font-medium text-ink">{eventMessage(event)}</p>
                        <p className="mt-0.5 text-caption text-ink-soft">
                          {eventTypeLabel(event.type)} • {event.incubator_name} • {formatRelative(event.timestamp)}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
