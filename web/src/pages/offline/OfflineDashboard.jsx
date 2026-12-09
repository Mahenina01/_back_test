import React, { useEffect, useState } from 'react';

import {
  AlertTriangle, Bell, CheckCircle2, Egg, Plus, Radio, Router, WifiOff,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import IncubatorCard from '../../components/online/IncubatorCard';
import {
  Alert, Badge, Button, Card, EmptyState, PageHeader, StatCard,
} from '../../components/ui';
import { formatRelative, shortId } from '../../lib/format';
import { severityInfo } from '../../lib/severity';
import { bucketTrend } from '../../lib/stats';
import { useLocal } from '../../services/local/LocalContext';
import { localDb } from '../../services/storage/localDb';

export function ConnectionHelp() {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-body text-ink-soft">
      <li>Connectez cet appareil au Wi-Fi du MASTER <span className="num text-ink">Couveuse-XXXX</span> (ou au Wi-Fi de la ferme).</li>
      <li>L’application retrouve le MASTER toute seule (sinon : <span className="text-ink">Connexion au MASTER → Rechercher</span>).</li>
      <li>Aucune connexion Internet n’est nécessaire.</li>
    </ol>
  );
}

export default function OfflineDashboard() {
  const {
    modules, connection, activeAlerts: allAlerts, status, lastOk, lastError,
  } = useLocal();
  // Alertes des couveuses du MASTER affiché.
  const activeAlerts = allAlerts.filter((alert) => modules.some((module) => module.uid === alert.uid));
  const navigate = useNavigate();
  const [trends, setTrends] = useState({});
  const uids = modules.map((module) => module.uid).join(',');
  const reachable = connection === 'local_ok' ? modules.filter((module) => module.link === 'local_ok').length : 0;
  const unreachable = modules.filter((module) => !(connection === 'local_ok' && module.link === 'local_ok'));
  const running = modules.filter((module) => module.cycle).length;
  const byUid = Object.fromEntries(modules.map((module) => [module.uid, module]));

  // Petites courbes : mesures gardées sur cet appareil (12 dernières heures).
  useEffect(() => {
    if (!uids) return undefined;
    let alive = true;
    const load = () => uids.split(',').forEach((uid) => {
      localDb.readings(uid, Date.now() - 12 * 3600e3)
        .then((rows) => { if (alive) setTrends((current) => ({ ...current, [uid]: bucketTrend(rows) })); })
        .catch(() => {});
    });
    load();
    const timer = setInterval(load, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [uids]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tableau de bord local"
        description={modules.length
          ? `Vue d'ensemble de vos ${modules.length} couveuse${modules.length > 1 ? 's' : ''} par le réseau local, sans Internet.`
          : 'Supervision directe de vos couveuses par le réseau local, sans Internet.'}
        meta={lastOk ? <span className="text-caption text-ink-soft">Dernière réception {formatRelative(lastOk)}</span> : null}
        actions={<Button as={Link} to="/offline/ajout" variant="primary" icon={Plus}>Ajouter une couveuse</Button>}
      />

      {connection === 'local_unreachable' && (
        <Alert tone="crit" title="MASTER injoignable" action={<Button as={Link} to="/offline/connexion" size="sm">Vérifier la connexion</Button>}>
          {lastError || 'Le MASTER ne répond pas.'} {modules.length > 0 && 'Les valeurs affichées sont les dernières reçues. Les couveuses continuent de réguler seules.'}
        </Alert>
      )}

      <section aria-label="Indicateurs clés" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Couveuses" value={modules.length} icon={Egg} tone="brand" to="/offline/couveuses"
          hint={running ? `${running} incubation${running > 1 ? 's' : ''} en cours` : status ? 'MASTER et SLAVES relayés' : 'Connues sur cet appareil'} />
        <StatCard label="Joignables" value={reachable} icon={CheckCircle2}
          tone={modules.length && reachable === modules.length ? 'ok' : reachable ? 'warn' : 'idle'}
          hint={!modules.length ? 'Aucune couveuse connue' : reachable === modules.length ? 'Toutes les données arrivent' : `${modules.length - reachable} sans données en temps réel`} />
        <StatCard label="Injoignables" value={unreachable.length} icon={WifiOff} tone={unreachable.length ? 'crit' : 'idle'}
          hint={unreachable.length ? unreachable.map((module) => module.nom).join(', ') : 'Aucune coupure'}
          to={unreachable.length ? '/offline/connexion' : undefined} />
        <StatCard label="Alertes actives" value={activeAlerts.length} icon={Bell} tone={activeAlerts.length ? 'crit' : 'idle'}
          hint={activeAlerts.length ? 'À traiter' : 'Tout est normal'} to="/offline/alertes" />
      </section>

      {modules.length === 0 ? (
        <Card>
          <EmptyState icon={Router} title={connection === 'local_connecting' ? 'Recherche du MASTER…' : 'Aucune couveuse trouvée'}
            description="L’application se connecte directement au MASTER de votre installation."
            action={<Button as={Link} to="/offline/connexion" variant="primary">Configurer la connexion</Button>} />
          <div className="mx-auto mt-2 max-w-lg pb-4"><ConnectionHelp /></div>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="local-fleet-title">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="local-fleet-title" className="text-title text-ink">Mes couveuses</h2>
              <Link to="/offline/couveuses" className="text-body font-medium text-ink-soft hover:text-ink">Tout gérer</Link>
            </div>
            {/* Une seule couveuse : pleine largeur ; plusieurs : côte à côte si la place le permet. */}
            <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,34rem),1fr))]">
              {modules.map((module) => (
                <IncubatorCard key={module.uid} incubator={module} trend={trends[module.uid]} onOpen={() => navigate(`/offline/supervision?module=${module.uid}`)} />
              ))}
            </div>
          </section>
          <aside className="space-y-6">
            <Card title="Alertes actives" icon={AlertTriangle} padding="none" actions={<Link to="/offline/alertes" className="text-caption font-medium text-ink-soft hover:text-ink">Tout voir</Link>}>
              {activeAlerts.length === 0 ? (
                <div className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
                  <p className="text-body text-ink-soft">Aucune alerte active.</p>
                  <Badge tone="ok" className="mt-2">Tout fonctionne normalement</Badge>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {activeAlerts.slice(0, 5).map((alert) => (
                    <li key={alert.id} className="px-4 py-3 sm:px-5">
                      <p className="text-body font-medium text-ink">{alert.message}</p>
                      <p className="mt-0.5 flex items-center gap-2 text-caption text-ink-soft">
                        <Badge tone={severityInfo(alert.severity).tone} size="sm">{severityInfo(alert.severity).label}</Badge>
                        {byUid[alert.uid]?.nom ?? shortId(alert.uid)} · depuis {formatRelative(alert.startedAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {status && (
              <Card title="Réseau local" icon={Radio} padding="none">
                <dl className="space-y-2.5 px-4 pb-4 pt-3 text-body sm:px-5 sm:pb-5">
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">MASTER</dt><dd className="truncate font-medium text-ink" title={status.id}>{status.name || shortId(status.id)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">Liaison sans fil</dt><dd>{status.radio ? <Badge tone="ok" size="sm">Active</Badge> : <Badge tone="crit" size="sm">Coupée</Badge>}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">En ligne</dt><dd>{status.cloud ? <Badge tone="ok" size="sm">Oui</Badge> : <Link className="text-caption font-medium text-brand-ink underline" to="/offline/reseau">Non · passer en ligne</Link>}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">Mesures à transmettre</dt><dd className="num text-ink">{status.journal?.pending ?? '—'}</dd></div>
                </dl>
              </Card>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
