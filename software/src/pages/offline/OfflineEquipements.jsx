import React, { useCallback, useEffect, useState } from 'react';

import {
  AlertTriangle, BellRing, Crown, Globe, KeyRound, Link2, Lock, PlusCircle, Radar, RefreshCw, RotateCcw, Router, Search, Unlink, Wifi,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, notify, PageHeader,
} from '../../components/ui';
import { formatRelative, shortId, signalLabel } from '../../lib/format';
import { INCUBATOR_ID } from '../../services/local/espClient';
import { useLocal } from '../../services/local/LocalContext';
import { organiseActions } from '../../services/local/localModel';

const POLL_MS = 3000;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const PRINTABLE = /^[\x20-\x7e]*$/;
// Mêmes règles que le firmware (net.cpp handleApSave) : nom 1-32, mot de passe WPA2 8-63.
const apNameError = (value) => (value && (value.length > 32 || !PRINTABLE.test(value)) ? '1 à 32 caractères, sans accents' : '');
const apPassError = (value) => (value && (value.length < 8 || value.length > 63 || !PRINTABLE.test(value)) ? '8 à 63 caractères, sans accents' : '');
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
      description="Vous passez par le Wi-Fi de la ferme : le mot de passe de maintenance est demandé. Connecté directement au Wi-Fi de la couveuse, il ne l’est pas.">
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
          <Field label="Nom de la couveuse" hint="Affiché sur l’écran, par les autres couveuses et en ligne (24 caractères)." className="min-w-[14rem] flex-1">
            <input className="input-field" maxLength={24} value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Button type="submit" loading={busy === 'name'} disabled={!name.trim() || name.trim() === info?.name}>Enregistrer</Button>
        </form>

        <div className="space-y-2 border-t border-line pt-4">
          <p className="text-body text-ink-soft">
            Numéro de la couveuse <span className="num select-all text-ink">{info?.id}</span>
            {' '}<Badge size="sm" tone="outline">{info?.id_source === 'firmware' ? 'd’origine' : info?.id_source === 'local' ? 'saisi sur place' : 'créé automatiquement'}</Badge>
          </p>
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            setConfirm({ kind: 'id', value: newId.trim().toLowerCase() });
          }}>
            <Field label="Remplacer par le numéro d’une couveuse existante" hint="Collez le numéro donné par l’espace en ligne pour reprendre son historique." className="min-w-[16rem] flex-1"
              error={newId && !INCUBATOR_ID.test(newId.trim()) ? 'Numéro attendu, par exemple 6f233a97-67ce-4c74-af1b-8c79fe37877a' : ''}>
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
          run('cloud', () => client.setCloudKey(cloudKey.trim(), password), 'Clé de connexion enregistrée');
          setCloudKey('');
        }}>
          <Field label="Clé de connexion en ligne" hint={`Actuelle : ${info?.cloud?.key ?? 'inconnue'}. Affichée une seule fois par l’espace en ligne (Équipements → Mettre en ligne). Vide : retire la clé.`} className="min-w-[16rem] flex-1">
            <input className="input-field num" type="password" autoComplete="off" value={cloudKey} onChange={(event) => setCloudKey(event.target.value)} />
          </Field>
          <Button type="submit" icon={KeyRound} loading={busy === 'cloud'}>Enregistrer</Button>
        </form>

        <form className="flex flex-wrap items-end gap-3 border-t border-line pt-4" onSubmit={(event) => {
          event.preventDefault();
          run('mesh', () => client.setMeshKey(meshKey.trim(), password), 'Clé d’installation enregistrée');
          setMeshKey('');
        }}>
          <Field label="Clé de l’installation"
            hint={`Empreinte : ${info?.mesh?.fingerprint || 'aucune'}. Identique sur toutes les couveuses d’une installation (64 caractères : chiffres et lettres a à f). Normalement réglée par l’assistant.`}
            className="min-w-[16rem] flex-1" error={meshKey && !/^[0-9a-f]{64}$/i.test(meshKey.trim()) ? '64 caractères : chiffres et lettres a à f' : ''}>
            <input className="input-field num" type="password" autoComplete="off" value={meshKey} onChange={(event) => setMeshKey(event.target.value)} />
          </Field>
          <Button type="submit" icon={KeyRound} loading={busy === 'mesh'} disabled={!/^[0-9a-f]{64}$/i.test(meshKey.trim())}>Enregistrer</Button>
        </form>

        <div className="space-y-2 border-t border-line pt-4">
          <p className="flex items-center gap-2 text-body font-semibold text-ink"><RotateCcw className="h-4 w-4 text-crit" /> Remise à l’état d’usine</p>
          <p className="text-caption text-ink-soft">
            Efface le rôle MASTER/SLAVE, le nom, le Wi-Fi, le point d’accès, les réglages d’incubation, les alarmes et le journal des mesures.
            La couveuse redémarre « A CONFIGURER », prête pour l’assistant « Ajouter une couveuse ». Son identifiant est conservé.
          </p>
          <Button variant="danger" icon={RotateCcw} loading={busy === 'factory'} onClick={() => setConfirm({ kind: 'factory' })}>
            Remettre à l’état d’usine
          </Button>
        </div>
      </div>

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} variant={confirm?.kind === 'factory' ? 'danger' : 'primary'}
        title={confirm?.kind === 'factory' ? `Remettre « ${info?.name || 'cette couveuse'} » à l’état d’usine ?`
          : confirm?.kind === 'role' ? `Passer cette couveuse en ${roleTarget === 'master' ? 'MASTER' : 'SLAVE'} ?` : 'Changer l’identifiant ?'}
        confirmLabel={confirm?.kind === 'factory' ? 'Tout effacer' : 'Confirmer'}
        message={confirm?.kind === 'factory'
          ? (info?.role === 'master'
            ? 'Tous ses réglages sont effacés et ses SLAVES perdent leur MASTER : il faudra la réinstaller, puis rajouter les SLAVES avec l’assistant. Action définitive.'
            : 'Tous ses réglages sont effacés et elle quitte son MASTER. Elle redémarre en couveuse neuve. Action définitive.')
          : confirm?.kind === 'role'
          ? (roleTarget === 'slave'
            ? 'La couveuse redémarre en SLAVE : ses SLAVES actuels sont libérés et il ne se connecte plus à Internet. Associez-le ensuite depuis un autre MASTER.'
            : 'La couveuse redémarre en MASTER, sans SLAVE. Ajoutez-le ensuite dans « Connexion au MASTER ».')
          : 'Elle sera vue comme une autre couveuse (historique en ligne séparé). Ses associations devront être refaites.'}
        onConfirm={() => {
          const action = confirm;
          setConfirm(null);
          if (action.kind === 'factory') run('factory', () => client.factoryReset(password), 'Remise à l’état d’usine : la couveuse redémarre');
          if (action.kind === 'role') run('role', () => client.setRole(roleTarget, password), 'Rôle enregistré : la couveuse redémarre');
          if (action.kind === 'id') run('id', () => client.setIdentity({ id: action.value }, password), 'Identifiant enregistré (appliqué au redémarrage)').then(() => setNewId(''));
          if (action.kind === 'regen') run('regen', () => client.setIdentity({ regenerate: '1' }, password), 'Nouvel identifiant généré (appliqué au redémarrage)');
        }} />
    </Card>
  );
}

// Point d'accès de la couveuse (nom, mot de passe, ouverture) et, pour un MASTER,
// passage en ligne par le Wi-Fi de la ferme (accès depuis Internet).
function NetworkSettings({ client, info, password, onChanged }) {
  const ap = info?.ap ?? {};
  const wifi = info?.wifi ?? {};
  const master = info?.role === 'master';
  const viaAp = client?.host?.split(':')[0] === (ap.ip || '192.168.4.1');
  const [apName, setApName] = useState(ap.ssid ?? '');
  const [apPass, setApPass] = useState('');
  const [ssid, setSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [networks, setNetworks] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(null);
  useEffect(() => { setApName(ap.ssid ?? ''); }, [ap.ssid]);
  useEffect(() => { if (wifi.ssid && !ssid) setSsid(wifi.ssid); }, [wifi.ssid]);

  const run = async (key, work, success) => {
    setBusy(key);
    try {
      await work();
      notify.success(success);
      await onChanged();
      return true;
    } catch (error) {
      notify.error('Modification refusée', error.message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const scan = async () => {
    setScanning(true);
    try {
      for (let i = 0; i < 12; i += 1) {
        const result = await client.scanWifi();
        if (!result.scanning) {
          const unique = [...new Map((result.networks || []).filter((n) => n.ssid).map((n) => [n.ssid, n])).values()];
          setNetworks(unique.sort((a, b) => b.rssi - a.rssi));
          break;
        }
        await wait(1500);
      }
    } catch (error) {
      notify.error('Recherche impossible', error.message);
    } finally {
      setScanning(false);
    }
  };

  const nameTrim = apName.trim();
  const apChanged = (nameTrim && nameTrim !== ap.ssid) || apPass;
  const apValid = nameTrim && !apNameError(nameTrim) && !apPassError(apPass);
  const wifiError = wifiPass && wifiPass.length < 8 ? '8 caractères minimum (vide : réseau ouvert)' : '';
  const lanHint = wifi.connected ? ' Elle reste joignable par le Wi-Fi de la ferme : l’application la retrouve toute seule.' : '';
  const apState = ap.on
    ? (ap.rescue ? { tone: 'warn', label: 'Ouvert (secours)' } : { tone: 'ok', label: 'Ouvert' })
    : (ap.held_closed ? { tone: 'idle', label: 'Fermé jusqu’au redémarrage' } : { tone: 'idle', label: 'Fermé' });

  const confirmText = {
    close: `Le point d’accès « ${ap.ssid} » est coupé${ap.clients ? ` et ${ap.clients} appareil(s) connecté(s) seront déconnectés` : ''}. Il ne se rouvre pas automatiquement avant le prochain redémarrage (ou depuis l’écran de la couveuse).${viaAp ? ' Cette application y est connectée : elle perdra la couveuse.' : ''}${lanHint}`,
    rename: `Le point d’accès redémarre sous le nom « ${nameTrim} »${apPass ? ' avec le nouveau mot de passe' : ''}. Les appareils connectés devront s’y reconnecter.${viaAp ? ' Reconnectez ce téléphone / ordinateur au nouveau réseau puis revenez dans l’application.' : ''}`,
    reset: `Retour au nom Couveuse-XXXX et au mot de passe d’origine (affiché dans l’écran Wi-Fi de la couveuse). Les appareils connectés devront s’y reconnecter.`,
    wifi: `La couveuse rejoint le réseau « ${ssid.trim()} » pour passer en ligne (accès depuis Internet). Le point d’accès reste ouvert pendant la tentative.`,
  };

  const apply = (kind) => {
    if (kind === 'close') return run('ap-toggle', () => client.setAp({ on: '0' }, password), 'Point d’accès fermé');
    if (kind === 'rename') {
      const fields = { ssid: nameTrim };
      if (apPass) fields.password = apPass;
      return run('ap-save', () => client.setAp(fields, password), 'Point d’accès renommé').then((ok) => { if (ok) setApPass(''); });
    }
    if (kind === 'reset') return run('ap-reset', () => client.setAp({ reset: '1' }, password), 'Nom et mot de passe d’origine rétablis');
    if (kind === 'wifi') {
      return run('wifi', () => client.setWifi(ssid.trim(), wifiPass, password), `Connexion à « ${ssid.trim()} » en cours`)
        .then((ok) => { if (ok) setWifiPass(''); });
    }
    return null;
  };

  return (
    <Card title="Point d’accès et mode en ligne" icon={Wifi}
      description="Réseau Wi-Fi diffusé par la couveuse (accès hors ligne) et, pour un MASTER, connexion au Wi-Fi de la ferme pour passer en ligne.">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="flex flex-wrap items-center gap-2 text-body text-ink">
              Point d’accès <span className="font-medium">« {ap.ssid || '—'} »</span>
              <Badge size="sm" tone={apState.tone}>{apState.label}</Badge>
              {ap.custom && <Badge size="sm" tone="outline">personnalisé</Badge>}
            </p>
            <p className="text-caption text-ink-soft">
              {ap.on ? `${ap.clients ?? 0} appareil(s) connecté(s)` : 'Ouvrez-le pour piloter la couveuse sans Internet.'}
            </p>
          </div>
          {ap.on
            ? <Button variant="danger-ghost" loading={busy === 'ap-toggle'} onClick={() => setConfirm('close')}>Fermer</Button>
            : <Button variant="primary" loading={busy === 'ap-toggle'} onClick={() => run('ap-toggle', () => client.setAp({ on: '1' }, password), 'Point d’accès ouvert')}>Ouvrir</Button>}
        </div>

        <form className="flex flex-wrap items-end gap-3 border-t border-line pt-4" onSubmit={(event) => {
          event.preventDefault();
          if (apValid && apChanged) setConfirm('rename');
        }}>
          <Field label="Nom du point d’accès" hint="1 à 32 caractères." error={apNameError(nameTrim)} className="min-w-[12rem] flex-1">
            <input className="input-field" maxLength={32} autoComplete="off" spellCheck={false} value={apName} onChange={(event) => setApName(event.target.value)} />
          </Field>
          <Field label="Nouveau mot de passe" hint="8 à 63 caractères. Vide : inchangé." error={apPassError(apPass)} className="min-w-[12rem] flex-1">
            <input className="input-field" type="password" maxLength={63} autoComplete="new-password" value={apPass} onChange={(event) => setApPass(event.target.value)} />
          </Field>
          <Button type="submit" icon={KeyRound} loading={busy === 'ap-save'} disabled={!apValid || !apChanged}>Enregistrer</Button>
          {ap.custom && <Button type="button" variant="ghost" loading={busy === 'ap-reset'} onClick={() => setConfirm('reset')}>Valeurs d’origine</Button>}
        </form>

        {master ? (
          <form className="space-y-3 border-t border-line pt-4" onSubmit={(event) => {
            event.preventDefault();
            if (ssid.trim() && !wifiError) setConfirm('wifi');
          }}>
            <p className="flex flex-wrap items-center gap-2 text-body text-ink">
              <Globe className="size-4 text-ink-soft" aria-hidden="true" />
              Mode en ligne
              {wifi.connected
                ? <Badge size="sm" tone="ok">{`Wi-Fi « ${wifi.ssid} »`}</Badge>
                : <Badge size="sm" tone={wifi.configured ? 'warn' : 'idle'}>{wifi.configured ? `« ${wifi.ssid} » injoignable` : 'Hors ligne'}</Badge>}
              {wifi.connected && <Badge size="sm" tone={info?.cloud?.online ? 'ok' : 'warn'}>{info?.cloud?.online ? 'En ligne' : 'Pas encore en ligne'}</Badge>}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Réseau Wi-Fi de la ferme" className="min-w-[12rem] flex-1">
                <input className="input-field" list="own-wifi-networks" autoComplete="off" spellCheck={false} value={ssid} onChange={(event) => setSsid(event.target.value)} />
              </Field>
              <datalist id="own-wifi-networks">{networks.map((n) => <option key={n.ssid} value={n.ssid}>{`${signalLabel(n.rssi)}${n.open ? ' · sans mot de passe' : ''}`}</option>)}</datalist>
              <Field label="Mot de passe du Wi-Fi" error={wifiError} className="min-w-[12rem] flex-1">
                <input className="input-field" type="password" autoComplete="off" value={wifiPass} onChange={(event) => setWifiPass(event.target.value)} />
              </Field>
              <Button type="button" variant="ghost" icon={Search} loading={scanning} onClick={scan}>Rechercher</Button>
              <Button type="submit" variant="primary" icon={Globe} loading={busy === 'wifi'} disabled={!ssid.trim() || Boolean(wifiError)}>Passer en ligne</Button>
            </div>
            <p className="text-caption text-ink-soft">Pour être visible en ligne, la couveuse a aussi besoin de sa clé de connexion (carte « Cette couveuse »).</p>
          </form>
        ) : (
          <p className="border-t border-line pt-4 text-caption text-ink-soft">
            Un SLAVE ne se connecte pas à Internet : il passe par son MASTER, sans fil. Le mode en ligne se règle sur le MASTER.
          </p>
        )}
      </div>

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} variant={confirm === 'close' ? 'danger' : 'primary'}
        title={{
          close: 'Fermer le point d’accès ?', rename: 'Modifier le point d’accès ?', reset: 'Revenir aux valeurs d’origine ?', wifi: 'Passer la couveuse en ligne ?',
        }[confirm] ?? ''}
        confirmLabel="Confirmer"
        message={confirmText[confirm] ?? ''}
        onConfirm={() => { const kind = confirm; setConfirm(null); apply(kind); }} />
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
  // Par le point d'accès de la couveuse : aucun mot de passe de maintenance.
  const unlocked = Boolean(password || info?.maintenance?.direct);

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
        description="Chaque couveuse a son propre numéro. Associez-la à un MASTER ou laissez-la autonome : la régulation reste locale dans tous les cas."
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
          Sans clé, la liaison sans fil reste coupée : aucune couveuse ne peut être détectée ni associée. Renseignez-la ci-dessous.
        </Alert>
      )}
      {!unlocked && <Unlock onUnlock={setPassword} />}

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
                    actions={unlocked ? organiseActions({ ...member, role: 'slave' }, { isMember: true }).filter((op) => member.online || op === 'leave') : []}>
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
                    actions={unlocked ? organiseActions(entry, { isMember: memberIds.has(entry.id) }) : []}>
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
                Deux couveuses annoncent le même numéro. Toute association est bloquée pour ce numéro :
                connectez-vous à l’un d’eux et générez-lui un nouvel identifiant.
              </Alert>
            )}
          </Card>
        </div>
      )}

      {unlocked && info && <OwnSettings client={client} info={info} password={password} onChanged={async () => { await refreshInfo().catch(() => {}); await load(); }} />}
      {unlocked && info && <NetworkSettings client={client} info={info} password={password} onChanged={async () => { await refreshInfo().catch(() => {}); }} />}

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)}
        variant={confirm?.op === 'leave' ? 'danger' : 'primary'}
        title={confirmText[0]} confirmLabel={confirmText[1]} message={confirmText[2]}
        onConfirm={() => { const { entry, op } = confirm; setConfirm(null); execute(entry, op); }} />
    </div>
  );
}
