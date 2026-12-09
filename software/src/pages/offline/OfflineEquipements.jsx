import React, { useCallback, useEffect, useState } from 'react';

import {
  AlertTriangle, BellRing, Crown, KeyRound, Link2, Lock, PlusCircle, Radar, RefreshCw, Router, Unlink,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, notify, PageHeader,
} from '../../components/ui';
import { formatRelative, shortId } from '../../lib/format';
import { INCUBATOR_ID } from '../../services/local/espClient';
import { useLocal } from '../../services/local/LocalContext';
import { organiseActions } from '../../services/local/localModel';

const POLL_MS = 3000;
const OP_LABELS = {
  join: { label: 'Associer', icon: Link2, done: 'associée à ce MASTER' },
  leave: { label: 'Retirer', icon: Unlink, done: 'retirée de ce MASTER' },
  identify: { label: 'Identifier', icon: BellRing, done: 'identification en cours (bips)' },
  promote: { label: 'Rôle MASTER', icon: Crown, done: 'redémarre en MASTER' },
};

function IdText({ id }) {
  return <span className="num text-caption text-ink-soft" title={id}>ID {shortId(id)}</span>;
}

// Mot de passe de maintenance : exigé par la couveuse pour toute modification,
// gardé en mémoire le temps de la session.
function Unlock({ onUnlock }) {
  const [value, setValue] = useState('');
  return (
    <Card title="Déverrouiller la configuration" icon={Lock}
      description="Le mot de passe de maintenance du MASTER est demandé pour modifier l’organisation. Il n’est pas enregistré sur cet appareil.">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); if (value) onUnlock(value); }}>
        <Field label="Mot de passe de maintenance" className="min-w-[14rem] flex-1">
          <input className="input-field" type="password" autoComplete="current-password" value={value} onChange={(event) => setValue(event.target.value)} />
        </Field>
        <Button type="submit" variant="primary" disabled={!value}>Déverrouiller</Button>
      </form>
    </Card>
  );
}

function ModuleRow({ entry, actions, busy, onAction, children }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-body font-medium text-ink">
          <span className="truncate">{entry.name || `Couveuse ${shortId(entry.id).slice(0, 4)}`}</span>
          <RoleBadge role={entry.role} />
          {entry.conflict && <Badge tone="crit" size="sm" icon={AlertTriangle}>ID en double</Badge>}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-2"><IdText id={entry.id} />{children}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {actions.map((op) => {
          const { label, icon } = OP_LABELS[op];
          return (
            <Button key={op} size="sm" icon={icon} variant={op === 'join' ? 'primary' : op === 'leave' ? 'danger-ghost' : 'secondary'}
              loading={busy === `${entry.id}:${op}`} disabled={Boolean(busy)} onClick={() => onAction(entry, op)}>
              {label}
            </Button>
          );
        })}
      </div>
    </li>
  );
}

function OwnSettings({ client, info, password, onChanged }) {
  const [name, setName] = useState(info?.name ?? '');
  const [newId, setNewId] = useState('');
  const [cloudKey, setCloudKey] = useState('');
  const [meshKey, setMeshKey] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(null);
  useEffect(() => { setName(info?.name ?? ''); }, [info?.name]);

  const run = async (key, work, success) => {
    setBusy(key);
    try {
      await work();
      notify.success(success);
      await onChanged();
    } catch (error) {
      notify.error('Modification refusée', error.message);
    } finally {
      setBusy('');
    }
  };
  const roleTarget = info?.role === 'master' ? 'slave' : 'master';

  return (
    <Card title="Cette couveuse" icon={Router}
      description="Identité et rôle de la couveuse à laquelle l’application est connectée. Les changements d’identifiant, de rôle et de clés s’appliquent au redémarrage.">
      {info?.restart_pending && (
        <Alert tone="warn" className="mb-4" title="Redémarrage nécessaire"
          action={<Button size="sm" loading={busy === 'reboot'} onClick={() => run('reboot', () => client.reboot(password), 'La couveuse redémarre')}>Redémarrer</Button>}>
          Une modification enregistrée sera appliquée au prochain démarrage.
        </Alert>
      )}
      <div className="space-y-5">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
          event.preventDefault();
          run('name', () => client.setIdentity({ name: name.trim() }, password), 'Nom enregistré sur la couveuse');
        }}>
          <Field label="Nom de la couveuse" hint="Affiché par les autres couveuses, le Cloud et l’écran (24 caractères)." className="min-w-[14rem] flex-1">
            <input className="input-field" maxLength={24} value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Button type="submit" loading={busy === 'name'} disabled={!name.trim() || name.trim() === info?.name}>Enregistrer</Button>
        </form>

        <div className="space-y-2 border-t border-line pt-4">
          <p className="text-body text-ink-soft">
            CLOUD_INCUBATOR_ID <span className="num select-all text-ink">{info?.id}</span>
            {' '}<Badge size="sm" tone="outline">{info?.id_source === 'firmware' ? 'firmware' : info?.id_source === 'local' ? 'saisi localement' : 'généré'}</Badge>
          </p>
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            setConfirm({ kind: 'id', value: newId.trim().toLowerCase() });
          }}>
            <Field label="Remplacer par l’identifiant d’une couveuse existante" hint="Collez l’ID fourni par le Cloud pour reprendre son historique." className="min-w-[16rem] flex-1"
              error={newId && !INCUBATOR_ID.test(newId.trim()) ? 'Format attendu : UUID (8-4-4-4-12)' : ''}>
              <input className="input-field num" value={newId} spellCheck={false} autoComplete="off" onChange={(event) => setNewId(event.target.value)} />
            </Field>
            <Button type="submit" disabled={!INCUBATOR_ID.test(newId.trim())} loading={busy === 'id'}>Remplacer</Button>
            <Button type="button" variant="ghost" loading={busy === 'regen'} onClick={() => setConfirm({ kind: 'regen' })}>Générer un nouvel ID</Button>
          </form>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-body text-ink-soft">Rôle actuel <RoleBadge role={info?.role} /></p>
          <Button icon={Crown} loading={busy === 'role'} onClick={() => setConfirm({ kind: 'role' })}>
            Passer en {roleTarget === 'master' ? 'MASTER' : 'SLAVE'}
          </Button>
        </div>

        <form className="flex flex-wrap items-end gap-3 border-t border-line pt-4" onSubmit={(event) => {
          event.preventDefault();
          run('cloud', () => client.setCloudKey(cloudKey.trim(), password), 'Clé Cloud enregistrée');
          setCloudKey('');
        }}>
          <Field label="Clé de synchronisation Cloud" hint={`Actuelle : ${info?.cloud?.key ?? 'inconnue'}. Affichée une seule fois par le Cloud (Équipements → Activer la synchronisation). Vide : retire la clé.`} className="min-w-[16rem] flex-1">
            <input className="input-field num" type="password" autoComplete="off" value={cloudKey} onChange={(event) => setCloudKey(event.target.value)} />
          </Field>
          <Button type="submit" icon={KeyRound} loading={busy === 'cloud'}>Enregistrer</Button>
        </form>

        <form className="flex flex-wrap items-end gap-3 border-t border-line pt-4" onSubmit={(event) => {
          event.preventDefault();
          run('mesh', () => client.setMeshKey(meshKey.trim(), password), 'Clé d’installation enregistrée');
          setMeshKey('');
        }}>
          <Field label="Clé réseau de l’installation (ESP-NOW)"
            hint={`Empreinte : ${info?.mesh?.fingerprint || 'aucune'}. Identique sur toutes les couveuses d’une installation (64 caractères hexadécimaux).`}
            className="min-w-[16rem] flex-1" error={meshKey && !/^[0-9a-f]{64}$/i.test(meshKey.trim()) ? '64 caractères hexadécimaux' : ''}>
            <input className="input-field num" type="password" autoComplete="off" value={meshKey} onChange={(event) => setMeshKey(event.target.value)} />
          </Field>
          <Button type="submit" icon={KeyRound} loading={busy === 'mesh'} disabled={!/^[0-9a-f]{64}$/i.test(meshKey.trim())}>Enregistrer</Button>
        </form>
      </div>

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} variant="primary"
        title={confirm?.kind === 'role' ? `Passer cette couveuse en ${roleTarget === 'master' ? 'MASTER' : 'SLAVE'} ?` : 'Changer l’identifiant ?'}
        confirmLabel="Confirmer"
        message={confirm?.kind === 'role'
          ? (roleTarget === 'slave'
            ? 'La couveuse redémarre en SLAVE : ses SLAVES actuels sont libérés et il ne se connecte plus à Internet. Associez-le ensuite depuis un autre MASTER.'
            : 'La couveuse redémarre en MASTER, sans SLAVE. Ajoutez-le ensuite dans « Connexion au MASTER ».')
          : 'Elle sera vue comme une autre couveuse (historique Cloud distinct). Ses associations devront être refaites.'}
        onConfirm={() => {
          const action = confirm;
          setConfirm(null);
          if (action.kind === 'role') run('role', () => client.setRole(roleTarget, password), 'Rôle enregistré : la couveuse redémarre');
          if (action.kind === 'id') run('id', () => client.setIdentity({ id: action.value }, password), 'Identifiant enregistré (appliqué au redémarrage)').then(() => setNewId(''));
          if (action.kind === 'regen') run('regen', () => client.setIdentity({ regenerate: '1' }, password), 'Nouvel identifiant généré (appliqué au redémarrage)');
        }} />
    </Card>
  );
}

export default function OfflineEquipements() {
  const {
    client, connection, info, password, setPassword, refreshInfo, lastError,
  } = useLocal();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    if (!client) return;
    try {
      setData(await client.getModules());
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [client]);

  useEffect(() => {
    setData(null);
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const execute = async (entry, op) => {
    const key = `${entry.id}:${op}`;
    setBusy(key);
    const name = entry.name || shortId(entry.id);
    try {
      const result = await client.organise(entry.id, op, password);
      if (result.request) await client.waitForOrganise(result.request);
      notify.success(`${name} : ${OP_LABELS[op].done}`);
      await load();
    } catch (err) {
      if (err.status === 401) setPassword('');
      notify.error(`${OP_LABELS[op].label} « ${name} » : échec`, err.message);
    } finally {
      setBusy('');
    }
  };
  const needsConfirm = (entry, op) => op === 'leave' || op === 'promote' || (op === 'join' && entry.assigned);
  const onAction = (entry, op) => (needsConfirm(entry, op) ? setConfirm({ entry, op }) : execute(entry, op));
  const confirmText = {
    leave: ['Retirer cette couveuse du MASTER ?', 'Retirer', 'Elle redevient libre et continue de réguler seule. Ses mesures ne sont plus relayées par ce MASTER.'],
    promote: ['Donner le rôle MASTER à cette couveuse ?', 'Passer en MASTER',
      'Elle quitte ce MASTER et redémarre en MASTER sans SLAVE. Ajoutez-la ensuite dans « Connexion au MASTER » pour l’organiser.'],
    join: ['Reprendre cette couveuse ?', 'Associer ici',
      `Elle est associée à « ${confirm?.entry?.master_name || shortId(confirm?.entry?.master_id)} » et le quittera pour ce MASTER. Vérifiez son identité (bouton Identifier) avant de confirmer.`],
  }[confirm?.op] ?? ['', '', ''];

  if (!client || (connection !== 'local_ok' && !data)) {
    return (
      <div className="space-y-6">
        <PageHeader title="Équipements" description="Organisation locale des couveuses : MASTER et SLAVES." />
        <Card>
          <EmptyState icon={Router} title={connection === 'local_connecting' ? 'Connexion au MASTER…' : 'MASTER injoignable'}
            description={lastError || 'L’organisation se configure uniquement sur le réseau local, connecté au MASTER.'}
            action={(
              <div className="flex flex-wrap justify-center gap-2">
                <Button as={Link} to="/offline/connexion">Connexion au MASTER</Button>
                <Button as={Link} to="/offline/ajout" variant="primary" icon={PlusCircle}>Ajouter une couveuse</Button>
              </div>
            )} />
        </Card>
      </div>
    );
  }

  const isMaster = data?.role === 'master';
  const members = data?.members ?? [];
  const detected = (data?.detected ?? []).filter((entry) => !entry.member);
  const memberIds = new Set(members.map((member) => member.id));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Équipements"
        description="Chaque couveuse est désignée par son CLOUD_INCUBATOR_ID. Associez-la à un MASTER ou laissez-la autonome : la régulation reste locale dans tous les cas."
        actions={(
          <>
            <Button icon={RefreshCw} onClick={load}>Actualiser</Button>
            <Button as={Link} to="/offline/ajout" variant="primary" icon={PlusCircle}>Ajouter une couveuse</Button>
          </>
        )}
      />
      {error && <Alert tone="crit" title="Liste indisponible">{error}</Alert>}
      {data && !data.key && (
        <Alert tone="warn" title="Clé réseau de l’installation absente">
          Sans clé, la radio ESP-NOW reste coupée : aucune couveuse ne peut être détectée ni associée. Renseignez-la ci-dessous.
        </Alert>
      )}
      {!password && <Unlock onUnlock={setPassword} />}

      {data?.role === 'unconfigured' && (
        <Alert tone="warn" title="Couveuse à configurer"
          action={<Button as={Link} to="/offline/ajout" size="sm" variant="primary">Lancer l’assistant</Button>}>
          Son rôle (MASTER ou SLAVE) n’est pas encore choisi : utilisez l’assistant « Ajouter une couveuse ».
        </Alert>
      )}
      {data && data.role === 'slave' && (
        <Card title="Couveuse SLAVE" icon={Router}>
          <p className="text-body text-ink-soft">
            {data.assigned
              ? <>Associée au MASTER <span className="font-medium text-ink">{data.master?.name || shortId(data.master?.id)}</span>{' '}
                {data.master?.reachable ? <Badge tone="ok" size="sm">joint</Badge> : <Badge tone="warn" size="sm">injoignable</Badge>}.
                {' '}L’organisation se gère depuis ce MASTER.</>
              : data.requested
                ? <>En attente de son MASTER (ID {shortId(data.requested)}) : il l’associera dès qu’il la recevra.</>
                : 'Libre : aucun MASTER. Elle sera proposée à l’association par les MASTER à portée.'}
          </p>
        </Card>
      )}

      {data && isMaster && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card title={`SLAVES de ce MASTER (${members.length}/${data.capacity})`} icon={Link2}
            description={`MASTER « ${data.self?.name} » · ID ${shortId(data.self?.id)}`}>
            {members.length === 0 ? (
              <EmptyState compact icon={Link2} title="Aucun SLAVE" description="Un MASTER peut fonctionner seul. Associez des couveuses détectées ci-contre." />
            ) : (
              <ul className="divide-y divide-line">
                {members.map((member) => (
                  <ModuleRow key={member.id} entry={{ ...member, role: 'slave' }} busy={busy} onAction={onAction}
                    actions={password ? organiseActions({ ...member, role: 'slave' }, { isMember: true }).filter((op) => member.online || op === 'leave') : []}>
                    {member.online
                      ? <Badge tone="ok" size="sm" dot>En ligne</Badge>
                      : <Badge tone="warn" size="sm" dot>Injoignable{member.last_seen_s >= 0 ? ` · vue ${formatRelative(Date.now() - member.last_seen_s * 1000)}` : ''}</Badge>}
                  </ModuleRow>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Couveuses détectées sur le réseau local" icon={Radar}
            description="Couveuses à portée radio partageant la clé de l’installation. Seuls ceux-ci peuvent être associés : aucune saisie d’adresse.">
            {detected.length === 0 ? (
              <EmptyState compact icon={Radar} title="Aucune autre couveuse détectée"
                description="Vérifiez qu’elles sont allumées, à portée et configurées avec la même clé réseau." />
            ) : (
              <ul className="divide-y divide-line">
                {detected.map((entry) => (
                  <ModuleRow key={`${entry.id}:${entry.role}:${entry.master_id}`} entry={entry} busy={busy} onAction={onAction}
                    actions={password ? organiseActions(entry, { isMember: memberIds.has(entry.id) }) : []}>
                    {entry.role === 'master'
                      ? <span className="text-caption text-ink-soft">{entry.members} SLAVE{entry.members > 1 ? 'S' : ''}</span>
                      : entry.assigned
                        ? <Badge tone="info" size="sm">Associée à {entry.master_name || shortId(entry.master_id)}</Badge>
                        : entry.requested
                          ? <Badge tone="ok" size="sm">Association en cours</Badge>
                          : <Badge tone="idle" size="sm">Libre</Badge>}
                  </ModuleRow>
                ))}
              </ul>
            )}
            {detected.some((entry) => entry.conflict) && (
              <Alert tone="crit" className="mt-3" title="Identifiant en double">
                Deux couveuses annoncent le même CLOUD_INCUBATOR_ID (firmware recopié ?). Toute association est bloquée pour cet ID :
                connectez-vous à l’un d’eux et générez-lui un nouvel identifiant.
              </Alert>
            )}
          </Card>
        </div>
      )}

      {password && info && <OwnSettings client={client} info={info} password={password} onChanged={async () => { await refreshInfo().catch(() => {}); await load(); }} />}

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)}
        variant={confirm?.op === 'leave' ? 'danger' : 'primary'}
        title={confirmText[0]} confirmLabel={confirmText[1]} message={confirmText[2]}
        onConfirm={() => { const { entry, op } = confirm; setConfirm(null); execute(entry, op); }} />
    </div>
  );
}
