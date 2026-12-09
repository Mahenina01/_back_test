import React from 'react';

import {
  Bell, CheckCircle2, Egg, Radio, Router, Wifi, WifiOff,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import IncubatorCard from '../../components/online/IncubatorCard';
import {
  Alert, Badge, Button, Card, EmptyState, Metric, PageHeader,
} from '../../components/ui';
import { formatRelative, shortId } from '../../lib/format';
import { severityInfo } from '../../lib/severity';
import { useLocal } from '../../services/local/LocalContext';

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
  const reachable = modules.filter((module) => module.link === 'local_ok').length;
  const unreachable = modules.length - reachable;
  const byUid = Object.fromEntries(modules.map((module) => [module.uid, module]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tableau de bord local"
        description="Supervision directe de vos couveuses par le réseau local, sans Internet."
        meta={lastOk ? <span className="text-caption text-ink-soft">Dernière réception {formatRelative(lastOk)}</span> : null}
      />

      {connection === 'local_unreachable' && (
        <Alert tone="crit" title="MASTER injoignable" action={<Button as={Link} to="/offline/connexion" size="sm">Vérifier la connexion</Button>}>
          {lastError || 'Le MASTER ne répond pas.'} {modules.length > 0 && 'Les valeurs affichées sont les dernières reçues. Les couveuses continuent de réguler seules.'}
        </Alert>
      )}

      <section aria-label="Synthèse" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Metric label="Couveuses" icon={Egg} value={modules.length} hint={status ? 'MASTER et SLAVES relayés' : 'Connues sur cet appareil'} />
        <Metric label="Joignables" icon={Wifi} value={connection === 'local_ok' ? reachable : 0}
          status={connection === 'local_ok' && modules.length ? { tone: 'ok', label: 'Temps réel' } : null} />
        <Metric label="Injoignables" icon={WifiOff} value={connection === 'local_ok' ? unreachable : modules.length}
          status={(connection === 'local_ok' ? unreachable : modules.length) ? { tone: 'warn', label: 'À vérifier' } : null} />
        <Metric label="Alertes actives" icon={Bell} value={activeAlerts.length}
          status={activeAlerts.length ? { tone: 'crit', label: 'À traiter' } : { tone: 'ok', label: 'Aucune' }} />
      </section>

      {modules.length === 0 ? (
        <Card>
          <EmptyState icon={Router} title={connection === 'local_connecting' ? 'Recherche du MASTER…' : 'Aucune couveuse trouvée'}
            description="L’application se connecte directement au MASTER de votre installation."
            action={<Button as={Link} to="/offline/connexion" variant="primary">Configurer la connexion</Button>} />
          <div className="mx-auto mt-2 max-w-lg pb-4"><ConnectionHelp /></div>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <section aria-label="Couveuses" className="grid content-start gap-4 md:grid-cols-2">
            {modules.map((module) => (
              <IncubatorCard key={module.uid} incubator={module} onOpen={() => navigate(`/offline/supervision?module=${module.uid}`)} />
            ))}
          </section>
          <aside className="space-y-6">
            <Card title="Alertes actives" icon={Bell} padding="sm" actions={<Button as={Link} to="/offline/alertes" size="sm" variant="ghost">Tout voir</Button>}>
              {activeAlerts.length === 0 ? (
                <p className="flex items-center gap-2 py-2 text-body text-ink-soft"><CheckCircle2 className="h-4 w-4 text-ok" /> Aucune alerte en cours</p>
              ) : (
                <ul className="divide-y divide-line">
                  {activeAlerts.slice(0, 5).map((alert) => (
                    <li key={alert.id} className="py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-body font-medium text-ink">{alert.message}</p>
                        <Badge tone={severityInfo(alert.severity).tone} size="sm">{severityInfo(alert.severity).label}</Badge>
                      </div>
                      <p className="text-caption text-ink-soft">{byUid[alert.uid]?.nom ?? shortId(alert.uid)} · depuis {formatRelative(alert.startedAt)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {status && (
              <Card title="Réseau local" icon={Radio} padding="sm">
                <dl className="space-y-2 text-body">
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">MASTER</dt><dd className="truncate" title={status.id}>{status.name || shortId(status.id)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">Liaison sans fil</dt><dd>{status.radio ? <Badge tone="ok" size="sm">Active</Badge> : <Badge tone="crit" size="sm">Coupée</Badge>}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">En ligne</dt><dd>{status.cloud ? <Badge tone="ok" size="sm">Oui</Badge> : <Link className="text-caption font-medium text-brand-ink underline" to="/offline/reseau">Non · passer en ligne</Link>}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">Mesures à transmettre</dt><dd className="num">{status.journal?.pending ?? '—'}</dd></div>
                </dl>
              </Card>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
