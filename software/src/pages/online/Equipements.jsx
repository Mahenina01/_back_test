import React, { useCallback, useEffect, useState } from 'react';

import {
  Cloud, Copy, Cpu, KeyRound, MoreHorizontal, Plus, PlusCircle, RefreshCw, Router, Trash2, TriangleAlert,
} from 'lucide-react';

import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, Modal, notify, PageHeader, Popover, Segmented, Spinner,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { cx, formatRelative, shortId } from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';

const INCUBATOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function StatusBadge({ device }) {
  if (device.awaiting_first_contact) return <Badge tone="info" dot>En attente du premier contact</Badge>;
  if (device.role === 'master') return <Badge tone={device.online ? 'ok' : 'crit'} dot pulse={device.online}>{device.online ? 'Connecté au serveur' : 'Hors ligne'}</Badge>;
  return <Badge tone={device.online ? 'ok' : 'warn'} dot pulse={device.online}>{device.online ? 'Relayé' : 'Injoignable'}</Badge>;
}

// La clé n'est renvoyée qu'une fois par l'API : elle doit être copiée maintenant.
function CopyButton({ value, label = 'Copier' }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { setCopied(false); }, [value]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); } catch { setCopied(false); }
  };
  return <Button icon={Copy} onClick={copy}>{copied ? 'Copié' : label}</Button>;
}

function KeyModal({ secret, onClose }) {
  return (
    <Modal open={Boolean(secret)} onClose={onClose} title="Clé de synchronisation Cloud" description={`${secret?.name ?? 'Couveuse'} · ID ${shortId(secret?.incubatorId)} · affichée une seule fois`}
      footer={<Button variant="primary" onClick={onClose}>J’ai copié la clé</Button>}>
      <ol className="list-decimal space-y-2 pl-5 text-body text-ink-soft">
        <li>Nouvelle couveuse : dans l’application (APK ou Desktop), assistant <span className="text-ink">« Ajouter une couveuse »</span> → rôle MASTER → <span className="text-ink">Synchronisation Cloud</span> : collez l’identifiant et la clé.</li>
        <li>Couveuse déjà installée : application en mode OFFLINE → <span className="text-ink">Équipements → Cette couveuse</span> (ou portail de secours) : collez la clé, puis redémarrez.</li>
        <li>Au premier contact, le MASTER est reconnu par son identifiant ; ses SLAVES apparaissent automatiquement.</li>
        <li>La clé ne pourra plus être relue. En cas de perte, générez-en une nouvelle.</li>
      </ol>
      <p className="mt-4 text-caption font-medium text-ink-soft">Identifiant (CLOUD_INCUBATOR_ID)</p>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row">
        <code className="num flex-1 break-all rounded-control border border-line bg-surface-muted p-3 text-caption text-ink">{secret?.incubatorId}</code>
        <CopyButton value={secret?.incubatorId ?? ''} />
      </div>
      <p className="mt-3 text-caption font-medium text-ink-soft">Clé de synchronisation</p>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row">
        <code className="num flex-1 break-all rounded-control border border-line bg-surface-muted p-3 text-caption text-ink">{secret?.key}</code>
        <CopyButton value={secret?.key ?? ''} />
      </div>
    </Modal>
  );
}

// Activation de la synchronisation Cloud d'une couveuse MASTER : désignée par son
// CLOUD_INCUBATOR_ID (couveuse existante du compte ou identifiant affiché par le module).
function RegisterModal({ open, onClose, incubators, keyed, onRegistered }) {
  const [form, setForm] = useState({ source: 'new', incubator_id: '', pasted: '', name: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const available = incubators.filter((incubator) => !keyed.has(incubator.id));
  useEffect(() => {
    if (open) { setForm({ source: 'new', incubator_id: '', pasted: '', name: '' }); setError(''); }
  }, [open]); // la liste disponible n'est relue qu'à l'ouverture
  const submit = async (event) => {
    event.preventDefault();
    if (form.source === 'new' && form.name.trim().length < 2) {
      setError('Donnez un nom à la couveuse (2 caractères minimum).');
      return;
    }
    // Nouvelle couveuse : identifiant créé ici, donné à la couveuse par l'assistant de l'application.
    const incubatorId = form.source === 'new' ? crypto.randomUUID()
      : form.source === 'existing' ? form.incubator_id : form.pasted.trim().toLowerCase();
    if (!INCUBATOR_ID.test(incubatorId)) {
      setError(form.source === 'existing' ? 'Choisissez une couveuse.' : 'Identifiant attendu : UUID affiché par la couveuse (8-4-4-4-12).');
      return;
    }
    setSaving(true);
    try {
      const created = await apiClient.registerMaster({ incubator_id: incubatorId, name: form.name.trim() || undefined });
      const incubator = incubators.find((item) => item.id === incubatorId);
      onRegistered({ incubatorId, name: incubator?.nom ?? form.name.trim(), key: created.device_key });
    } catch (err) {
      setError(err.message || 'Activation impossible.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Activer la synchronisation Cloud"
      description="Pour une couveuse MASTER. L’organisation MASTER/SLAVE se configure en local ; ses SLAVES apparaîtront ici automatiquement."
      footer={<><Button onClick={onClose} disabled={saving}>Annuler</Button><Button variant="primary" type="submit" form="register-master" loading={saving}>Générer la clé</Button></>}>
      <form id="register-master" onSubmit={submit} className="space-y-4">
        <Segmented label="Couveuse" value={form.source} onChange={(source) => { setForm({ ...form, source }); setError(''); }}
          options={[{ value: 'new', label: 'Nouvelle couveuse' }, { value: 'existing', label: 'Déjà dans le compte' }, { value: 'pasted', label: 'Identifiant de la couveuse' }]} />
        {form.source === 'new' ? (
          <Field label="Nom de la couveuse MASTER" error={error} required
            hint="Un identifiant est créé dans votre compte ; l’assistant de l’application le donnera à la couveuse avec la clé.">
            <input className="input-field" maxLength={24} autoComplete="off" placeholder="ex. Bâtiment A" value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </Field>
        ) : form.source === 'existing' ? (
          <Field label="Couveuse MASTER" error={error} hint={available.length ? 'Couveuses sans synchronisation active.' : 'Toutes vos couveuses ont déjà une clé.'}>
            <select className="input-field" value={form.incubator_id} onChange={(event) => setForm({ ...form, incubator_id: event.target.value })}>
              <option value="">— Choisir —</option>
              {available.map((incubator) => <option key={incubator.id} value={incubator.id}>{incubator.nom} · {shortId(incubator.id)}</option>)}
            </select>
          </Field>
        ) : (
          <>
            <Field label="CLOUD_INCUBATOR_ID" error={error} required
              hint="Affiché par la plateforme OFFLINE (Équipements → Cette couveuse), le portail de secours ou l’écran du module.">
              <input className="input-field num" placeholder="xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx" autoComplete="off" spellCheck={false}
                value={form.pasted} onChange={(event) => setForm({ ...form, pasted: event.target.value })} />
            </Field>
            <Field label="Nom (facultatif)" hint="Sinon, le nom annoncé par la couveuse.">
              <input className="input-field" maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
          </>
        )}
      </form>
    </Modal>
  );
}

// Ajout d'une couveuse : la configuration (rôle MASTER / SLAVE, clé, Wi-Fi)
// se fait sur place par l'assistant de l'application, connecté au Wi-Fi de la
// couveuse. Le Cloud prépare seulement l'identifiant et la clé d'un MASTER.
function AddModal({ open, onClose, masters, onPrepare }) {
  const [role, setRole] = useState('master');
  const [masterId, setMasterId] = useState('');
  useEffect(() => { if (open) { setRole('master'); setMasterId(''); } }, [open]);
  const shell = typeof window !== 'undefined' ? window.couveuseShell : null;
  const chosen = masters.find((master) => master.incubator_id === masterId);
  return (
    <Modal open={open} onClose={onClose} title="Ajouter une couveuse"
      description="Son rôle se choisit sur place, dans l’application : la couveuse est configurée par son propre Wi-Fi."
      footer={(
        <>
          <Button onClick={onClose}>Fermer</Button>
          {shell?.openSetup && <Button variant="primary" onClick={() => shell.openSetup()}>Ouvrir l’assistant de l’application</Button>}
        </>
      )}>
      <div className="space-y-4">
        <Segmented label="Rôle" value={role} onChange={setRole}
          options={[{ value: 'master', label: 'MASTER' }, { value: 'slave', label: 'SLAVE d’un MASTER' }]} />
        {role === 'master' ? (
          <div className="space-y-3 text-body text-ink-soft">
            <p>Pour la synchroniser avec le Cloud, préparez d’abord son identifiant et sa clé : l’assistant les lui donnera, avec le Wi-Fi de la ferme.</p>
            <Button variant="primary" icon={KeyRound} onClick={onPrepare}>Préparer la synchronisation Cloud</Button>
            <p className="text-caption">Sans Cloud, lancez directement l’assistant : vous pourrez l’activer plus tard.</p>
          </div>
        ) : (
          <div className="space-y-3 text-body text-ink-soft">
            <p>Rien à créer dans le Cloud : un SLAVE est relayé par son MASTER et apparaît ici automatiquement. Dans l’assistant, choisissez son MASTER.</p>
            {masters.length > 0 && (
              <Field label="MASTER de rattachement" hint="Son identifiant, à coller dans l’assistant si ce MASTER n’est pas encore enregistré sur l’appareil.">
                <select className="input-field" value={masterId} onChange={(event) => setMasterId(event.target.value)}>
                  <option value="">— Choisir —</option>
                  {masters.filter((master) => master.incubator_id).map((master) => (
                    <option key={master.id} value={master.incubator_id}>{master.incubator_name || master.name || 'MASTER'} · {shortId(master.incubator_id)}</option>
                  ))}
                </select>
              </Field>
            )}
            {chosen && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <code className="num flex-1 break-all rounded-control border border-line bg-surface-muted p-3 text-caption text-ink">{chosen.incubator_id}</code>
                <CopyButton value={chosen.incubator_id} />
              </div>
            )}
          </div>
        )}
        <Alert tone="info" title="Sur place, avec l’application (APK ou Desktop)">
          {shell?.openSetup
            ? 'Bouton « Ouvrir l’assistant de l’application » ci-dessous.'
            : 'Fermez le Cloud (« Changer de mode »), puis « Ajouter une couveuse ». Un navigateur ne peut pas joindre la couveuse : utilisez l’application.'}
        </Alert>
      </div>
    </Modal>
  );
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
              {device.incubator_id ? `ID ${shortId(device.incubator_id)}` : 'Couveuse refusée (identifiant en conflit)'}
            </p>
          </div>
        </div>
        <Popover width="w-60" label={`Actions de ${title}`} trigger={({ toggle, props }) => (
          <Button variant="ghost" size="icon-sm" onClick={toggle} {...props}><MoreHorizontal className="h-4 w-4" /></Button>
        )}>
          {({ close }) => (
            <div className="p-1.5">
              {isMaster && (
                <button type="button" className="flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-body hover:bg-surface-muted" onClick={() => { close(); onAction('rotate', device); }}>
                  <KeyRound className="h-4 w-4 text-ink-soft" /> Générer une nouvelle clé
                </button>
              )}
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
        {device.last_seen_at ? `Vu ${formatRelative(device.last_seen_at)}` : 'Jamais vu'}{device.fw_version ? ` · firmware ${device.fw_version}` : ''}
      </p>
    </div>
  );
}

export default function Equipements() {
  const { incubators, loadIncubators } = useIncubator();
  const [devices, setDevices] = useState(null);
  const [error, setError] = useState('');
  const [registering, setRegistering] = useState(false);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState(null);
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
    if (pending.type === 'rotate') {
      run(async () => setSecret({
        incubatorId: pending.device.incubator_id,
        name: pending.device.incubator_name || pending.device.name,
        key: (await apiClient.rotateDeviceKey(pending.device.id)).device_key,
      }));
    } else {
      run(() => apiClient.deleteDevice(pending.device.id), 'Couveuse retirée du compte');
    }
  };

  const list = devices || [];
  const keyed = new Set(list.filter((device) => device.has_key).map((device) => device.incubator_id).filter(Boolean));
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
        description="Organisation déclarée par vos MASTER : chaque couveuse est identifiée par son CLOUD_INCUBATOR_ID. Le rôle MASTER / SLAVE se choisit à l’installation, sur place, avec l’assistant de l’application ; si un lien tombe, chaque couveuse continue de réguler seule."
        actions={(
          <>
            <Button icon={RefreshCw} onClick={refresh} loading={busy} aria-label="Actualiser">Actualiser</Button>
            <Button icon={Plus} onClick={() => setRegistering(true)}>Activer la synchronisation Cloud</Button>
            <Button variant="primary" icon={PlusCircle} onClick={() => setAdding(true)}>Ajouter une couveuse</Button>
          </>
        )}
      />
      {error && <Alert tone="crit" title="Équipements indisponibles">{error}</Alert>}

      {devices === null ? <Spinner /> : masters.length === 0 ? (
        <Card>
          <EmptyState icon={Router} title="Aucune couveuse synchronisée"
            description="Activez la synchronisation d’une couveuse MASTER avec son identifiant (CLOUD_INCUBATOR_ID). Ses SLAVES, associés en local, apparaîtront dès qu’elle les relaiera."
            action={<Button variant="primary" icon={PlusCircle} onClick={() => setAdding(true)}>Ajouter une couveuse</Button>} />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-body">
            <Badge tone="outline">{masters.length} MASTER · {list.length - masters.length} SLAVE{list.length - masters.length > 1 ? 'S' : ''}</Badge>
            <Badge tone={offline ? 'warn' : 'ok'} dot>{offline ? `${offline} injoignable${offline > 1 ? 's' : ''}` : 'Tous joignables'}</Badge>
            {refused > 0 && <Badge tone="crit">{refused} refusé{refused > 1 ? 's' : ''} (identifiant en conflit)</Badge>}
          </div>

          {masters.map((master) => {
            const slaves = slavesOf(master);
            return (
              <section key={master.id} aria-label={`Réseau du MASTER ${master.incubator_name || shortId(master.incubator_id)}`} className="rounded-card border border-line bg-surface-muted/60 p-3 sm:p-5">
                {/* Serveur -> MASTER */}
                <div className="flex items-center gap-3 text-caption text-ink-soft">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface text-info shadow-card"><Cloud className="h-4 w-4" /></span>
                  <span className="font-medium text-ink">Serveur Cloud</span>
                  <span className={cx('h-px flex-1 border-t-2', master.online ? 'border-ok' : 'border-dashed border-crit')} aria-hidden="true" />
                  <span>{master.online ? 'Internet : liaison active' : 'Internet : liaison interrompue'}</span>
                </div>
                <div className="ml-4 mt-2 border-l-2 border-line pl-4 pt-2 sm:ml-[15px]">
                  <div className="max-w-xl">
                    <NodeCard device={master} onAction={(type, device) => setConfirm({ type, device })} />
                  </div>
                  {/* MASTER -> SLAVES (ESP-NOW) */}
                  <p className="mt-4 text-caption font-medium uppercase tracking-wide text-ink-faint">
                    Radio ESP-NOW · {slaves.length} SLAVE{slaves.length > 1 ? 'S' : ''}
                  </p>
                  {slaves.length === 0 ? (
                    <p className="mt-2 text-body text-ink-soft">Aucun SLAVE : ce MASTER fonctionne seul. Les associations se font en local (plateforme OFFLINE → Équipements).</p>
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

      <AddModal open={adding} onClose={() => setAdding(false)} masters={masters}
        onPrepare={() => { setAdding(false); setRegistering(true); }} />
      <RegisterModal open={registering} onClose={() => setRegistering(false)} incubators={incubators} keyed={keyed}
        onRegistered={(created) => { setRegistering(false); setSecret(created); refresh(); loadIncubators?.(); }} />
      <KeyModal secret={secret} onClose={() => setSecret(null)} />
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={executeConfirmed}
        title={confirm?.type === 'rotate' ? 'Générer une nouvelle clé ?' : 'Retirer cette couveuse du compte ?'}
        message={confirm?.type === 'rotate'
          ? 'L’ancienne clé est révoquée immédiatement : le MASTER ne se synchronise plus tant que la nouvelle n’a pas été saisie en local. Les couveuses continuent de fonctionner localement.'
          : 'La couveuse (et ses SLAVES s’il s’agit d’un MASTER) ne sera plus acceptée par ce compte. Elle continue de fonctionner localement ; l’historique déjà reçu est conservé.'}
        confirmLabel={confirm?.type === 'rotate' ? 'Nouvelle clé' : 'Retirer'}
      />
    </div>
  );
}
