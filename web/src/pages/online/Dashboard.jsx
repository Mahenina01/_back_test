import React, { useEffect, useMemo, useState } from 'react';

import {
  Activity, Bell, CheckCircle2, Egg, Link2Off, Plus, Router, Search, WifiOff, X,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { useAlerts } from '../../components/online/AlertsContext';
import ActiveAlertsCard from '../../components/online/ActiveAlertsCard';
import ActivityFeed from '../../components/online/ActivityFeed';
import IncubatorCard from '../../components/online/IncubatorCard';
import {
  Badge, Button, Card, EmptyState, PageHeader, Segmented, Select, Skeleton, StatCard,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { useAuth } from '../../hooks/useAuth';
import {
  filterGroups, groupByMaster, matchesFilter, ROLE_FILTERS, STATUS_FILTERS,
} from '../../lib/fleet';
import { couveuseNumber, displayNumber, formatRelative } from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';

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

// « Actualisé il y a 2 min · automatique » : relu toutes les 30 s.
function RefreshedAt({ at }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((value) => value + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="mt-1 flex items-center gap-1.5 text-caption text-ink-soft">
      <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-ok" aria-hidden="true" />
      Actualisé {formatRelative(new Date(at).toISOString())} · automatique
    </p>
  );
}

const cardsGrid = 'grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,34rem),1fr))]';
const plural = (count, word) => `${count} ${word}${count > 1 ? 'S' : ''}`;

// Un réseau : le MASTER en tête, ses SLAVES reliées en dessous par un trait.
// Filtre actif : masterShown = false n'affiche que l'en-tête du MASTER, pour situer ses SLAVES.
function Network({
  master, slaves, trends, onOpen, masterShown = true, totalSlaves = slaves.length, slavesHidden = false,
}) {
  const number = master.number ?? displayNumber(master.hardware_id, master.id);
  return (
    <section aria-label={`MASTER ${master.nom} et ses SLAVES`} className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-accent-soft/40 px-4 py-3 sm:px-5">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-control bg-surface text-brand-strong ring-1 ring-line">
          <Router className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="min-w-[11rem] flex-1">
          <h3 className="break-words text-lead font-semibold uppercase tracking-wide text-ink">{master.nom}</h3>
          <p className="text-caption text-ink-soft">
            <span className="font-semibold text-brand-ink">MASTER</span>
            <span aria-hidden="true"> · </span>
            <span className="num">N° {number}</span>
          </p>
        </div>
        <Badge tone="outline" size="sm">
          {!totalSlaves ? 'Aucune SLAVE reliée'
            : !slavesHidden && slaves.length < totalSlaves ? `${slaves.length} sur ${plural(totalSlaves, 'SLAVE')}`
              : `${plural(totalSlaves, 'SLAVE')} reliée${totalSlaves > 1 ? 's' : ''}`}
        </Badge>
      </header>

      <div className="p-3 sm:p-4">
        {masterShown
          ? <IncubatorCard incubator={master} trend={trends[master.id]} onOpen={() => onOpen(master)} />
          : <p className="text-caption italic text-ink-soft">Seules les SLAVES de ce MASTER qui correspondent au filtre sont affichées.</p>}

        {slaves.length > 0 && (
          <div className="ml-3 border-l border-line-strong pl-3 pt-3 sm:ml-6 sm:pl-5">
            <p className="mb-2 text-label uppercase text-ink-soft">SLAVES de {master.nom}</p>
            <div className={cardsGrid}>
              {slaves.map((slave) => (
                <div key={slave.id} className="relative">
                  <span className="absolute -left-3 top-8 w-3 border-t border-line-strong sm:-left-5 sm:w-5" aria-hidden="true" />
                  <IncubatorCard incubator={slave} masterName={master.nom} trend={trends[slave.id]} onOpen={() => onOpen(slave)} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

// Barre de filtre sur une ligne : recherche, état, type, MASTER. Les choix
// restent dans l'adresse de la page. Compteurs affichés à partir de 10 couveuses.
const STATUS_SHOWN = ['all', 'alerts', 'offline'];

function FilterBar({
  filter, setFilter, counts, masters, active, onReset, showCounts,
}) {
  const statusOptions = [...STATUS_SHOWN, ...(STATUS_SHOWN.includes(filter.status) ? [] : [filter.status])]
    .map((value) => ({ value, label: STATUS_FILTERS[value].label, count: showCounts ? counts[value] : undefined }));
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <label className="relative block min-w-0 sm:w-56">
        <span className="sr-only">Rechercher une couveuse</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
        <input
          type="search"
          value={filter.query}
          onChange={(event) => setFilter({ query: event.target.value })}
          placeholder="Nom ou numéro…"
          className="input-field pl-9"
        />
      </label>
      <Segmented label="État des couveuses" value={filter.status} onChange={(status) => setFilter({ status })} options={statusOptions} />
      <Select
        aria-label="Type de couveuse"
        className="sm:w-40"
        value={filter.role}
        onChange={(role) => setFilter({ role })}
        options={Object.entries(ROLE_FILTERS).map(([value, { label }]) => ({ value, label: value === 'all' ? 'Tous les types' : label }))}
      />
      {masters.length > 1 && (
        <Select
          aria-label="MASTER"
          className="sm:w-52"
          value={filter.master}
          onChange={(master) => setFilter({ master })}
          options={[{ value: '', label: 'Tous les MASTER' }, ...masters.map((master) => ({ value: String(master.id), label: `MASTER ${master.nom}` }))]}
        />
      )}
      {active && <Button variant="ghost" size="sm" icon={X} onClick={onReset} className="sm:ml-auto">Effacer</Button>}
    </div>
  );
}

// Groupe à part (SLAVES sans MASTER dans le compte, couveuses sans carte).
function OtherGroup({ icon: Icon, title, hint, items, trends, onOpen }) {
  if (!items.length) return null;
  return (
    <section aria-label={title} className="rounded-card border border-dashed border-line-strong p-3 sm:p-4">
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-surface-sunken text-ink-soft"><Icon className="h-4 w-4" aria-hidden="true" /></span>
        <h3 className="text-lead font-semibold text-ink">{title}</h3>
        <span className="text-caption text-ink-soft">{hint}</span>
      </header>
      <div className={cardsGrid}>
        {items.map((item) => (
          <IncubatorCard key={item.id} incubator={item} trend={trends[item.id]} onOpen={() => onOpen(item)} />
        ))}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { incubators, loading, selectIncubator } = useIncubator();
  const { active: activeAlarms, loaded: alarmsLoaded } = useAlerts();
  const navigate = useNavigate();
  const [events, setEvents] = useState(null);
  const [trends, setTrends] = useState({});
  const [refreshedAt, setRefreshedAt] = useState(() => Date.now());
  useEffect(() => { setRefreshedAt(Date.now()); }, [incubators]);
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
  const groups = useMemo(() => groupByMaster(incubators), [incubators]);
  const [params, setParams] = useSearchParams();
  const filter = {
    query: params.get('q') || '',
    status: STATUS_FILTERS[params.get('etat')] ? params.get('etat') : 'all',
    role: ROLE_FILTERS[params.get('type')] ? params.get('type') : 'all',
    master: groups.networks.some((network) => String(network.master.id) === params.get('master')) ? params.get('master') : '',
  };
  const filterActive = Boolean(filter.query.trim() || filter.status !== 'all' || filter.role !== 'all' || filter.master);
  const setFilter = (change) => {
    const next = { ...filter, ...change };
    const query = {};
    if (next.query) query.q = next.query;
    if (next.status !== 'all') query.etat = next.status;
    if (next.role !== 'all') query.type = next.role;
    if (next.master) query.master = next.master;
    setParams(query, { replace: true });
  };
  const counts = Object.fromEntries(Object.keys(STATUS_FILTERS).map((status) => [
    status, incubators.filter((item) => matchesFilter(item, { query: filter.query, role: filter.role, status })).length,
  ]));
  const { networks, orphans, unlinked } = filterGroups(groups, filter);
  const shownCount = networks.reduce((sum, network) => sum + (network.masterShown ? 1 : 0) + network.slaves.length, 0) + orphans.length + unlinked.length;
  const orphanMasters = [...new Set(orphans.map((slave) => couveuseNumber(slave.gateway_hardware_id)).filter(Boolean))];

  const open = (incubator) => { selectIncubator(incubator.id); navigate('/supervision'); };
  const openById = (id) => { selectIncubator(id); navigate('/supervision'); };

  return (
    <div className="space-y-6">
      <PageHeader
        title={firstName ? `Bonjour ${firstName}` : 'Tableau de bord'}
        description={total ? `Vue d'ensemble de vos ${total} couveuse${total > 1 ? 's' : ''}.` : 'Vue d’ensemble de votre élevage.'}
        actions={<Button as={Link} to="/couveuses?ajout=1" variant="primary" icon={Plus}>Ajouter une couveuse</Button>}
      >
        {total ? <RefreshedAt at={refreshedAt} /> : null}
      </PageHeader>


      {loading && !total ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-[7.5rem]" />)}</div>
      ) : !total ? <Onboarding /> : (
        <>
          <section aria-label="Indicateurs clés" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Couveuses" value={total} icon={Egg} tone="brand" hint={running ? `${running} incubation${running > 1 ? 's' : ''} en cours` : 'Aucune incubation en cours'} to="/couveuses" />
            <StatCard label="En ligne" value={online} icon={CheckCircle2} tone={online === total ? 'ok' : online ? 'warn' : 'crit'} hint={online === total ? 'Toutes les données arrivent' : `${total - online} sans données temps réel`} />
            <StatCard label="Hors ligne" value={disconnected.length} icon={WifiOff} tone={disconnected.length ? 'crit' : 'idle'} hint={disconnected.length ? disconnected.map((incubator) => incubator.nom).join(', ') : withoutModule ? `${withoutModule} sans module associé` : 'Aucune coupure'} to={disconnected.length ? '/equipements' : undefined} />
            <StatCard label="Alertes" value={alarmsLoaded ? activeAlarms.length : '…'} icon={Bell} tone={activeAlarms.length ? 'crit' : 'idle'} hint={activeAlarms.length ? 'À traiter' : 'Tout est normal'} to="/alertes" />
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

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <section aria-labelledby="fleet-title" className="min-w-0">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 id="fleet-title" className="text-title text-ink">Mes couveuses</h2>
                  {groups.networks.length > 0 && (
                    <p className="text-caption text-ink-soft">
                      {plural(groups.networks.length, 'MASTER')} · {plural(total - groups.networks.length - groups.unlinked.length, 'SLAVE')}
                      {filterActive && ` · ${shownCount} affichée${shownCount > 1 ? 's' : ''}`}
                    </p>
                  )}
                </div>
                <Link to="/couveuses" className="text-body font-medium text-ink-soft hover:text-ink">Tout gérer</Link>
              </div>
              <FilterBar
                filter={filter}
                setFilter={setFilter}
                counts={counts}
                showCounts={total >= 10}
                masters={groups.networks.map((network) => network.master)}
                active={filterActive}
                onReset={() => setParams({}, { replace: true })}
              />
              {shownCount === 0 && (
                <Card>
                  <EmptyState icon={Search} title="Aucune couveuse ne correspond au filtre" description="Changez la recherche, le type ou l'état choisi."
                    action={<Button icon={X} onClick={() => setParams({}, { replace: true })}>Effacer le filtre</Button>} />
                </Card>
              )}
              {/* Un bloc par MASTER : ses SLAVES sont rangées dessous, reliées par un trait. */}
              <div className="space-y-5">
                {networks.map(({
                  master, slaves, masterShown, totalSlaves, slavesHidden,
                }) => (
                  <Network key={master.id} master={master} slaves={slaves} masterShown={masterShown} totalSlaves={totalSlaves} slavesHidden={slavesHidden} trends={trends} onOpen={open} />
                ))}
                <OtherGroup
                  icon={Link2Off}
                  title="SLAVES dont le MASTER n'est pas dans votre compte"
                  hint={orphanMasters.length ? `MASTER N° ${orphanMasters.join(', ')}` : ''}
                  items={orphans}
                  trends={trends}
                  onOpen={open}
                />
                <OtherGroup
                  icon={Egg}
                  title="Sans couveuse reliée"
                  hint="À relier depuis Équipements"
                  items={unlinked}
                  trends={trends}
                  onOpen={open}
                />
              </div>
            </section>

            <aside className="space-y-6">
              <ActiveAlertsCard onOpenIncubator={openById} />
              <ActivityFeed events={events} />
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
