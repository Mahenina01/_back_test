import React, { useCallback, useEffect, useState } from 'react';

import {
  Cloud, Cpu, MoreHorizontal, PlusCircle, RefreshCw, Router, Trash2, TriangleAlert,
} from 'lucide-react';

import AddCouveuseModal from '../../components/online/AddCouveuseModal';
import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Alert, Badge, Button, Card, ConfirmDialog, EmptyState, notify, PageHeader, Popover, Spinner,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { cx, displayNumber, formatRelative, shortId } from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';

function StatusBadge({ device }) {
  if (device.awaiting_first_contact) return <Badge tone="info" dot>En attente du premier contact</Badge>;
  if (device.role === 'master') return <Badge tone={device.online ? 'ok' : 'crit'} dot pulse={device.online}>{device.online ? 'Connecté au serveur' : 'Hors ligne'}</Badge>;
  return <Badge tone={device.online ? 'ok' : 'warn'} dot pulse={device.online}>{device.online ? 'Relayé' : 'Injoignable'}</Badge>;
}

function NodeCard({ device, onAction }) {
  const isMaster = device.role === 'master';
  const title = device.incubator_name || device.name || (isMaster ? 'MASTER' : 'SLAVE');
  return (
    <div className={cx('rounded-card border bg-surface p-4 shadow-card', device.awaiting_first_contact ? 'border-info/40' : !device.online ? (isMaster ? 'border-crit/40' : 'border-warn/40') : 'border-line')}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cx('flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-control', isMaster ? 'bg-brand-soft text-brand-ink' : 'bg-surface-muted text-ink-soft')}>
            {isMaster ? <Router className="h-[18px] w-[18px]" /> : <Cpu className="h-[18px] w-[18px]" />}
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-body font-semibold text-ink">
              <span className="truncate">{title}</span><RoleBadge role={device.role} />
            </p>
            <p className="num truncate text-caption text-ink-soft" title={device.incubator_id ?? ''}>
              {device.incubator_id ? `N° ${displayNumber(device.hardware_id, device.incubator_id)}` : 'Couveuse refusée (numéro en conflit)'}
            </p>
          </div>
        </div>
        <Popover width="w-60" label={`Actions de ${title}`} trigger={({ toggle, props }) => (
          <Button variant="ghost" size="icon-sm" onClick={toggle} {...props}><MoreHorizontal className="h-4 w-4" /></Button>
        )}>
          {({ close }) => (
            <div className="p-1.5">
              <button type="button" className="flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-body text-crit hover:bg-crit-soft" onClick={() => { close(); onAction('delete', device); }}>
                <Trash2 className="h-4 w-4" /> Retirer du compte
              </button>
            </div>
          )}
        </Popover>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <StatusBadge device={device} />
        {!device.incubator_id && <Badge tone="crit" icon={TriangleAlert}>Refusé</Badge>}
      </div>
      <p className="mt-2 text-caption text-ink-soft">
        {device.last_seen_at ? `Vu ${formatRelative(device.last_seen_at)}` : 'Jamais vu'}{device.fw_version ? ` · version ${device.fw_version}` : ''}
      </p>
    </div>
  );
}

export default function Equipements() {
  const { loadIncubators } = useIncubator();
  const [devices, setDevices] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try { setDevices(await apiClient.getDevices()); setError(''); } catch (err) { setError(err.message || 'Impossible de charger les équipements.'); setDevices((current) => current ?? []); }
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => clearInterval(timer);
  }, [refresh]);

  const run = async (action, success) => {
    setBusy(true);
    try { await action(); await refresh(); await loadIncubators?.(); if (success) notify.success(success); } catch (err) { notify.error('Opération impossible', err.message); } finally { setBusy(false); }
  };
  const executeConfirmed = () => {
    const pending = confirm;
    setConfirm(null);
    run(() => apiClient.deleteDevice(pending.device.id), 'Couveuse retirée du compte');
  };

  const list = devices || [];
  const masters = list.filter((device) => device.role === 'master');
  const slavesOf = (master) => list.filter((device) => device.role === 'slave' && device.gateway_id === master.id);
  // SLAVES dont le MASTER n'est plus dans le compte (organisation changée localement).
  const orphans = list.filter((device) => device.role === 'slave' && !masters.some((master) => master.id === device.gateway_id));
  const offline = list.filter((device) => !device.online && !device.awaiting_first_contact).length;
  const refused = list.filter((device) => !device.incubator_id).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gestion des équipements"
        description="Vos couveuses en ligne et leurs SLAVES. Pour en ajouter une : son numéro suffit. Si un lien tombe, chaque couveuse continue de réguler seule."
        actions={(
          <>
            <Button icon={RefreshCw} onClick={refresh} loading={busy} aria-label="Actualiser">Actualiser</Button>
            <Button variant="primary" icon={PlusCircle} onClick={() => setAdding(true)}>Ajouter une couveuse</Button>
          </>
        )}
      />
      {error && <Alert tone="crit" title="Équipements indisponibles">{error}</Alert>}

      {devices === null ? <Spinner /> : masters.length === 0 ? (
        <Card>
          <EmptyState icon={Router} title="Aucune couveuse en ligne"
            description="Passez la couveuse en ligne sur place (application hors ligne → Mode en ligne), puis ajoutez-la ici avec son numéro. Ses SLAVES apparaîtront automatiquement."
            action={<Button variant="primary" icon={PlusCircle} onClick={() => setAdding(true)}>Ajouter une couveuse</Button>} />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-body">
            <Badge tone="outline">{masters.length} MASTER · {list.length - masters.length} SLAVE{list.length - masters.length > 1 ? 'S' : ''}</Badge>
            <Badge tone={offline ? 'warn' : 'ok'} dot>{offline ? `${offline} injoignable${offline > 1 ? 's' : ''}` : 'Tous joignables'}</Badge>
            {refused > 0 && <Badge tone="crit">{refused} refusé{refused > 1 ? 's' : ''} (numéro en conflit)</Badge>}
          </div>

          {masters.map((master) => {
            const slaves = slavesOf(master);
            return (
              <section key={master.id} aria-label={`Réseau du MASTER ${master.incubator_name || shortId(master.incubator_id)}`} className="rounded-card border border-line bg-surface-muted/60 p-3 sm:p-5">
                {/* Serveur -> MASTER */}
                <div className="flex items-center gap-3 text-caption text-ink-soft">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface text-info shadow-card"><Cloud className="h-4 w-4" /></span>
                  <span className="font-medium text-ink">Espace en ligne</span>
                  <span className={cx('h-px flex-1 border-t-2', master.online ? 'border-ok' : 'border-dashed border-crit')} aria-hidden="true" />
                  <span>{master.online ? 'Internet : liaison active' : 'Internet : liaison interrompue'}</span>
                </div>
                <div className="ml-4 mt-2 border-l-2 border-line pl-4 pt-2 sm:ml-[15px]">
                  <div className="max-w-xl">
                    <NodeCard device={master} onAction={(type, device) => setConfirm({ type, device })} />
                  </div>
                  {/* MASTER -> SLAVES (ESP-NOW) */}
                  <p className="mt-4 text-caption font-medium uppercase tracking-wide text-ink-faint">
                    Sans fil · {slaves.length} SLAVE{slaves.length > 1 ? 'S' : ''}
                  </p>
                  {slaves.length === 0 ? (
                    <p className="mt-2 text-body text-ink-soft">Aucun SLAVE : ce MASTER fonctionne seul. Les associations se font en local (application hors ligne → Équipements).</p>
                  ) : (
                    <ul className="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {slaves.map((slave) => (
                        <li key={slave.id} className="relative">
                          <NodeCard device={slave} onAction={(type, device) => setConfirm({ type, device })} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            );
          })}
          {orphans.length > 0 && (
            <Card title="SLAVES sans MASTER synchronisé" icon={Cpu}
              description="Leur MASTER a été retiré du compte ou ils ont été réorganisés localement. Ils réapparaîtront sous leur MASTER dès qu’il les relaiera.">
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {orphans.map((slave) => <li key={slave.id}><NodeCard device={slave} onAction={(type, device) => setConfirm({ type, device })} /></li>)}
              </ul>
            </Card>
          )}
        </>
      )}

      <AddCouveuseModal open={adding} onClose={() => setAdding(false)}
        onAdded={(added) => { refresh(); loadIncubators?.(added?.incubator?.id); }} />
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={executeConfirmed}
        title="Retirer cette couveuse du compte ?"
        message="Elle n’envoie plus ses mesures à ce compte (ses SLAVES non plus s’il s’agit d’un MASTER) et continue de fonctionner sur place. L’historique est conservé et elle reste réservée à ce compte : vous pourrez la rajouter avec son numéro. Pour la céder à un autre compte, supprimez-la aussi dans « Mes couveuses »."
        confirmLabel="Retirer"
      />
    </div>
  );
}
