import React, { useEffect, useRef, useState } from 'react';

import {
  Check, CircleDashed, Cloud, KeyRound, Plug, RefreshCw, Router, Wifi, X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Alert, Button, Card, Field, notify, PageHeader, Spinner,
} from '../../components/ui';
import { cx, shortId } from '../../lib/format';
import { platform } from '../../platform';
import { createEspClient, DEFAULT_HOST, INCUBATOR_ID } from '../../services/local/espClient';
import { useLocal } from '../../services/local/LocalContext';
import { flow, randomKey, validInstallKey } from './wizardModel';

// Assistant d'installation d'une couveuse (même parcours que l'assistant
// « Installer un module » du projet de référence) :
// couveuse et rôle → alimentation → connexion à son point d'accès → Wi-Fi
// (MASTER) → application de la configuration → retour sur le réseau habituel.
// Le rôle MASTER / SLAVE est choisi ICI, jamais au téléversement du firmware.
// Chaque réglage est confirmé par la couveuse (API locale, mot de passe de
// maintenance) ; l'appareil est connecté au Wi-Fi de la NOUVELLE couveuse.

const STATE_KEY = 'couveuse.ajout';  // reprise si la page se recharge pendant l'installation
const AP_PASSWORD_HINT = 'couveuse123';
const TITLES = {
  identity: 'Couveuse', power: 'Alimentation', connect: 'Connexion', wifi: 'Wi-Fi', apply: 'Configuration', back: 'Retour', done: 'Terminé',
};

const EMPTY = {
  step: 'identity',
  name: '',
  role: 'master',
  masterChoice: 'known',
  masterId: '',
  meshKey: '',
  cloudId: '',
  cloudKey: '',
  host: DEFAULT_HOST,
  ssid: '',
  device: null,      // couveuse jointe : { id, name, ap, role }
  finalId: '',
  results: {},
};

function loadState() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STATE_KEY));
    if (saved?.step && saved.step !== 'done') return { ...EMPTY, ...saved };
  } catch { /* état illisible : nouvelle installation */ }
  return EMPTY;
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function Progress({ steps, current }) {
  const index = steps.indexOf(current);
  return (
    <ol className="flex flex-wrap gap-x-1 gap-y-2" aria-label="Étapes">
      {steps.map((step, i) => (
        <li key={step} aria-current={i === index ? 'step' : undefined}
          className={cx('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-medium',
            i < index ? 'bg-ok-soft text-ok' : i === index ? 'bg-brand-soft text-brand-ink' : 'bg-surface-muted text-ink-faint')}>
          {i < index ? <Check className="h-3.5 w-3.5" /> : <span className="num">{i + 1}</span>}
          {TITLES[step]}
        </li>
      ))}
    </ol>
  );
}

function Status({ ok, children }) {
  return (
    <p className={cx('flex items-start gap-2 rounded-control px-3 py-2 text-body', ok ? 'bg-ok-soft text-ok' : 'bg-surface-muted text-ink-soft')} role="status">
      {ok ? <Check className="mt-0.5 h-4 w-4 flex-shrink-0" /> : <Spinner className="mt-0.5 h-4 w-4 flex-shrink-0" />}
      <span>{children}</span>
    </p>
  );
}

function Actions({ children }) {
  return <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-line pt-4">{children}</div>;
}

function Choice({ checked, onChange, title, children, name, value }) {
  return (
    <label className={cx('flex cursor-pointer gap-3 rounded-card border p-3 transition-colors', checked ? 'border-brand-strong bg-brand-soft/40' : 'border-line hover:border-line-strong')}>
      <input type="radio" className="mt-1" name={name} value={value} checked={checked} onChange={onChange} />
      <span>
        <span className="block text-body font-semibold text-ink">{title}</span>
        <span className="block text-caption text-ink-soft">{children}</span>
      </span>
    </label>
  );
}

export default function AddCouveuse() {
  const navigate = useNavigate();
  const local = useLocal();
  const [data, setData] = useState(loadState);
  const [password, setPasswordField] = useState(local.password || '');
  const [wifiPassword, setWifiPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(null);      // /api/info de la couveuse jointe
  const [networks, setNetworks] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [association, setAssociation] = useState(null);  // SLAVE : état vu par son MASTER
  const [storedKey, setStoredKey] = useState('');
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(STATE_KEY, JSON.stringify({ ...data, cloudKey: '' })); } catch { /* non mémorisé */ }
  }, [data]);
  useEffect(() => {
    local.getInstallKey().then((key) => {
      if (!alive.current || !key) return;
      setStoredKey(key);
      setData((current) => (current.meshKey ? current : { ...current, meshKey: key }));
    }).catch(() => {});
  }, []);  // lecture unique au chargement

  const update = (patch) => setData((current) => ({ ...current, ...patch }));
  const steps = flow(data);
  const go = (step) => { setError(''); update({ step }); window.scrollTo?.(0, 0); };
  const next = () => go(steps[steps.indexOf(data.step) + 1]);
  const prev = () => go(steps[Math.max(0, steps.indexOf(data.step) - 1)]);
  const reset = () => {
    try { sessionStorage.removeItem(STATE_KEY); } catch { /* idem */ }
    setFound(null); setAssociation(null); setWifiPassword(''); setError('');
    setData({ ...EMPTY, meshKey: storedKey });
  };

  const knownMasters = local.masters.filter((item) => item.uid);
  const chosenMaster = data.masterChoice === 'known' ? knownMasters.find((item) => item.uid === data.masterId) : null;
  const masterId = (data.masterChoice === 'known' ? data.masterId : data.masterId.trim()).toLowerCase();

  // ---------------------------------------------------------------- Étape 1
  const validateIdentity = () => {
    const name = data.name.trim();
    if (name.length < 2 || new TextEncoder().encode(name).length > 24 || /["\\]/.test(name)) return 'Nom : 2 à 24 caractères, sans guillemet.';
    if (data.role === 'slave' && !INCUBATOR_ID.test(masterId)) return 'Choisissez le MASTER auquel rattacher cette couveuse.';
    if (!validInstallKey(data.meshKey)) {
      return data.role === 'master'
        ? 'Clé de l’installation : générez-la ou collez celle de vos autres couveuses (64 caractères hexadécimaux).'
        : 'Clé de l’installation : collez celle de son MASTER (64 caractères hexadécimaux).';
    }
    if (data.cloudId.trim() && !INCUBATOR_ID.test(data.cloudId.trim())) return 'Identifiant Cloud : format UUID attendu (8-4-4-4-12).';
    if (data.cloudKey.trim() && data.cloudKey.trim().length < 20) return 'Clé de synchronisation Cloud trop courte.';
    return '';
  };

  // ---------------------------------------------------------------- Étape 3 : recherche de la couveuse
  const client = (() => { try { return createEspClient(data.host); } catch { return null; } })();
  const searching = data.step === 'connect' || data.step === 'wifi';
  useEffect(() => {
    if (!searching || !client) return undefined;
    let stopped = false;
    let timer = null;
    const poll = async () => {
      try {
        await platform.ensureLocalNetwork();
        const info = await client.getInfo();
        if (!stopped) setFound(info);
      } catch {
        if (!stopped) setFound(null);
      }
      if (!stopped) timer = setTimeout(poll, 2500);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [searching, data.host]);

  const sameAsMaster = found && ((data.role === 'slave' && found.id === masterId) || knownMasters.some((item) => item.uid === found.id && found.role === 'master' && item.uid !== data.device?.id));

  const connectNext = async () => {
    if (!found || !client) return;
    setBusy(true);
    setError('');
    try {
      await client.setIdentity({}, password);  // vérifie le mot de passe, ne modifie rien
      local.setPassword(password);
      update({ device: { id: found.id, name: found.name, ap: found.ap?.ssid ?? '', role: found.role } });
      next();
    } catch (err) {
      setError(err.status === 401 ? 'Mot de passe de maintenance incorrect.' : err.message);
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- Étape 4 : Wi-Fi
  const scan = async () => {
    if (!client) return;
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
    } catch (err) {
      notify.error('Recherche impossible', err.message);
    } finally {
      setScanning(false);
    }
  };
  const wifiNext = () => {
    if (data.ssid.trim() && wifiPassword && wifiPassword.length < 8) { setError('Mot de passe du Wi-Fi : 8 caractères minimum.'); return; }
    if (data.cloudKey.trim() && !data.ssid.trim()) { setError('La synchronisation Cloud passe par le Wi-Fi de la ferme : indiquez le réseau.'); return; }
    next();
  };

  // ---------------------------------------------------------------- Étape 5 : application
  const operations = [
    { key: 'name', label: 'Nom' + (data.cloudId.trim() ? ' et identifiant Cloud' : '') },
    { key: 'mesh', label: 'Clé de l’installation' },
    ...(data.role === 'master' && data.ssid.trim() ? [{ key: 'wifi', label: `Wi-Fi « ${data.ssid.trim()} »` }] : []),
    ...(data.role === 'master' && data.cloudKey.trim() ? [{ key: 'cloud', label: 'Clé de synchronisation Cloud' }] : []),
    { key: 'role', label: data.role === 'master' ? 'Rôle MASTER' : `Rôle SLAVE de « ${chosenMaster?.name || shortId(masterId)} »` },
    { key: 'reboot', label: 'Redémarrage de la couveuse' },
  ];
  const apply = async () => {
    if (!client) return;
    setBusy(true);
    setError('');
    const results = {};
    const mark = (key, value) => { results[key] = value; update({ results: { ...results } }); };
    const step = async (key, work) => {
      mark(key, 'running');
      try { await work(); mark(key, 'ok'); } catch (err) { mark(key, 'failed'); throw err; }
    };
    try {
      const cloudId = data.cloudId.trim().toLowerCase();
      const finalId = cloudId || data.device?.id;
      await step('name', () => client.setIdentity(cloudId ? { name: data.name.trim(), id: cloudId } : { name: data.name.trim() }, password));
      await step('mesh', () => client.setMeshKey(data.meshKey.trim().toLowerCase(), password));
      if (data.role === 'master' && data.ssid.trim()) await step('wifi', () => client.setWifi(data.ssid.trim(), wifiPassword, password));
      if (data.role === 'master' && data.cloudKey.trim()) await step('cloud', () => client.setCloudKey(data.cloudKey.trim(), password));
      let restarting = false;
      await step('role', async () => {
        const answer = await client.setRole(data.role, password, data.role === 'slave' ? masterId : undefined);
        restarting = Boolean(answer.restarting);
      });
      await step('reboot', async () => { if (!restarting) await client.reboot(password); });
      const installKey = data.meshKey.trim().toLowerCase();
      await local.setInstallKey(installKey).catch(() => {});
      setStoredKey(installKey);  // proposée pour la couveuse suivante
      if (data.role === 'master') await local.rememberMaster({ uid: finalId, host: data.host, name: data.name.trim() });
      update({ finalId, cloudKey: '' });
      setWifiPassword('');
      await wait(1200);
      if (alive.current) go('back');
    } catch (err) {
      setError(err.status === 401 ? 'Mot de passe de maintenance incorrect.' : err.message);
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- Étape 6 : SLAVE associé par son MASTER
  const watchMaster = data.step === 'back' && data.role === 'slave' && chosenMaster;
  useEffect(() => {
    if (!watchMaster) return undefined;
    let stopped = false;
    let timer = null;
    const masterClient = createEspClient(chosenMaster.host);
    const poll = async () => {
      try {
        const organisation = await masterClient.getModules();
        const member = organisation.members?.find((item) => item.id === data.finalId);
        const seen = organisation.detected?.find((item) => item.id === data.finalId);
        if (!stopped) setAssociation(member ? 'member' : seen ? 'seen' : 'reachable');
      } catch {
        if (!stopped) setAssociation('unreachable');
      }
      if (!stopped) timer = setTimeout(poll, 3000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [watchMaster, data.finalId]);

  const finish = async () => {
    if (data.role === 'master') await local.selectMaster(data.finalId).catch(() => {});
    else if (chosenMaster) await local.selectMaster(chosenMaster.uid).catch(() => {});
    go('done');
  };

  // ---------------------------------------------------------------- Rendu
  let body = null;
  if (data.step === 'identity') {
    body = (
      <Card title="Ajouter une couveuse" icon={Router}
        description="Donnez-lui un nom et choisissez son rôle. Rien n’est encore envoyé à la couveuse.">
        <div className="space-y-5">
          <Field label="Nom de la couveuse" required hint="Affiché sur l’écran, par les autres couveuses et le Cloud (24 caractères).">
            <input className="input-field" maxLength={24} autoComplete="off" placeholder="ex. Bâtiment A" value={data.name}
              onChange={(event) => update({ name: event.target.value })} />
          </Field>

          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-body font-medium text-ink">Rôle de la couveuse</legend>
            <Choice name="role" value="master" checked={data.role === 'master'} onChange={() => update({ role: 'master' })} title="MASTER">
              Elle regroupe des SLAVES par radio et, si vous le souhaitez, se connecte au Wi-Fi de la ferme et au Cloud. Un MASTER peut fonctionner seul.
            </Choice>
            <Choice name="role" value="slave" checked={data.role === 'slave'} onChange={() => update({ role: 'slave' })} title="SLAVE d’un MASTER existant">
              Sans Wi-Fi : reliée par radio (ESP-NOW) à son MASTER, qui la relaie. Installez d’abord le MASTER.
            </Choice>
          </fieldset>

          {data.role === 'slave' && (
            <div className="space-y-3 rounded-card border border-line p-3">
              {knownMasters.length > 0 && (
                <Field label="MASTER de rattachement" required>
                  <select className="input-field" value={data.masterChoice === 'known' ? data.masterId : '__other'}
                    onChange={(event) => (event.target.value === '__other'
                      ? update({ masterChoice: 'pasted', masterId: '' })
                      : update({ masterChoice: 'known', masterId: event.target.value }))}>
                    <option value="">— Choisir —</option>
                    {knownMasters.map((item) => <option key={item.uid} value={item.uid}>{item.name || 'MASTER'} · ID {shortId(item.uid)}</option>)}
                    <option value="__other">Autre MASTER (identifiant)…</option>
                  </select>
                </Field>
              )}
              {(data.masterChoice === 'pasted' || knownMasters.length === 0) && (
                <Field label="Identifiant du MASTER" required hint="Affiché par le MASTER (Équipements → Cette couveuse, portail ou Cloud).">
                  <input className="input-field num" spellCheck={false} autoComplete="off" placeholder="xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx"
                    value={data.masterChoice === 'pasted' ? data.masterId : ''} onChange={(event) => update({ masterChoice: 'pasted', masterId: event.target.value })} />
                </Field>
              )}
            </div>
          )}

          <div className="space-y-2 border-t border-line pt-4">
            <p className="flex items-center gap-2 text-body font-medium text-ink"><KeyRound className="h-4 w-4 text-ink-soft" /> Clé de l’installation</p>
            <p className="text-caption text-ink-soft">
              La même sur toutes les couveuses de l’installation : sans elle, MASTER et SLAVES ne se reconnaissent pas.
              {storedKey ? ' Une clé est mémorisée sur cet appareil.' : ''}
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Clé (64 caractères hexadécimaux)" className="min-w-[16rem] flex-1">
                <input className="input-field num" spellCheck={false} autoComplete="off" value={data.meshKey}
                  onChange={(event) => update({ meshKey: event.target.value.trim() })} />
              </Field>
              {data.role === 'master' && !storedKey && <Button onClick={() => update({ meshKey: randomKey() })}>Générer une clé</Button>}
            </div>
            {data.role === 'master' && !storedKey && data.meshKey && (
              <Alert tone="warn" title="Conservez cette clé">Elle sera mémorisée sur cet appareil ; notez-la aussi pour configurer vos couveuses depuis un autre appareil.</Alert>
            )}
          </div>

          {data.role === 'master' && (
            <details className="rounded-card border border-line p-3" open={Boolean(data.cloudId || data.cloudKey)}>
              <summary className="flex cursor-pointer items-center gap-2 text-body font-medium text-ink"><Cloud className="h-4 w-4 text-ink-soft" /> Synchronisation Cloud (facultatif)</summary>
              <p className="mt-2 text-caption text-ink-soft">
                Dans le Cloud : Équipements → Ajouter une couveuse → Préparer la synchronisation. Collez ici l’identifiant et la clé obtenus. Vous pourrez aussi le faire plus tard.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Identifiant Cloud de la couveuse">
                  <input className="input-field num" spellCheck={false} autoComplete="off" placeholder="xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx"
                    value={data.cloudId} onChange={(event) => update({ cloudId: event.target.value.trim() })} />
                </Field>
                <Field label="Clé de synchronisation Cloud">
                  <input className="input-field num" type="password" spellCheck={false} autoComplete="off"
                    value={data.cloudKey} onChange={(event) => update({ cloudKey: event.target.value.trim() })} />
                </Field>
              </div>
            </details>
          )}

          {error && <Alert tone="crit">{error}</Alert>}
        </div>
        <Actions>
          <Button variant="primary" onClick={() => { const message = validateIdentity(); if (message) setError(message); else next(); }}>Commencer l’installation</Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'power') {
    body = (
      <Card title="Mise sous tension" icon={Plug}>
        <div className="space-y-3 text-body text-ink-soft">
          <p>Branchez la couveuse et mettez-la sous tension.</p>
          <p>Sur son écran (page <span className="text-ink">Système</span>), une couveuse neuve affiche <span className="num font-semibold text-ink">A CONFIGURER</span> : son point d’accès Wi-Fi s’ouvre automatiquement.</p>
          <p className="text-caption">Couveuse déjà installée ? L’assistant la reconfigure : elle prend le nouveau rôle et quitte son ancienne organisation. Ouvrez son point d’accès depuis l’écran tactile : menu Wi-Fi → <span className="text-ink">Point d’accès local : ON</span>.</p>
        </div>
        <Actions>
          <Button onClick={prev}>Retour</Button>
          <Button variant="primary" onClick={next}>La couveuse est allumée</Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'connect') {
    body = (
      <Card title="Connexion à la couveuse" icon={Wifi}>
        <div className="space-y-4">
          <p className="text-body text-ink-soft">La couveuse a créé son propre réseau Wi-Fi. Dans les réglages Wi-Fi de cet appareil, connectez-vous à :</p>
          <p className="rounded-control bg-surface-muted px-3 py-2 text-body text-ink">
            <span className="font-semibold">Couveuse-ESP32-XXXX</span> — mot de passe du point d’accès (par défaut <code className="num">{AP_PASSWORD_HINT}</code>)
            <br /><span className="text-caption text-ink-soft">XXXX est propre à chaque couveuse. Revenez ensuite dans l’application.</span>
          </p>
          {platform.kind === 'web' && window.location.protocol === 'https:' && (
            <Alert tone="warn" title="Navigateur en HTTPS">Le navigateur bloque la connexion locale à la couveuse : utilisez l’application (APK ou Desktop).</Alert>
          )}
          {found
            ? sameAsMaster
              ? <Alert tone="warn" title={`« ${found.name} » est déjà un MASTER enregistré`}>Vous êtes sans doute encore connecté à son réseau : connectez-vous au Wi-Fi de la NOUVELLE couveuse.</Alert>
              : (
                <div className="rounded-card border border-ok/40 bg-ok-soft/40 p-3">
                  <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-ink"><Check className="h-4 w-4 text-ok" /> Couveuse détectée : {found.name} <RoleBadge role={found.role} /></p>
                  <p className="num mt-1 text-caption text-ink-soft">ID {found.id} · {found.ap?.ssid}</p>
                </div>
              )
            : <Status ok={false}>Recherche de la couveuse… Une fois connecté à son réseau, elle apparaît ici automatiquement.</Status>}
          <Field label="Mot de passe de maintenance" required hint="Sur une couveuse neuve, c’est le mot de passe de son point d’accès (sauf mot de passe défini dans le firmware).">
            <input className="input-field" type="password" autoComplete="current-password" value={password} onChange={(event) => setPasswordField(event.target.value)} />
          </Field>
          <details>
            <summary className="cursor-pointer text-caption text-ink-soft">Adresse de la couveuse (avancé)</summary>
            <Field label="Adresse" className="mt-2 max-w-xs" hint="192.168.4.1 sur son point d’accès.">
              <input className="input-field num" value={data.host} onChange={(event) => update({ host: event.target.value.trim() })} />
            </Field>
          </details>
          {error && <Alert tone="crit">{error}</Alert>}
        </div>
        <Actions>
          <Button onClick={prev}>Retour</Button>
          <Button variant="primary" loading={busy} disabled={!found || sameAsMaster || !password} onClick={connectNext}>Suivant</Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'wifi') {
    body = (
      <Card title="Wi-Fi de la ferme" icon={Wifi}
        description="Le MASTER se connecte à votre box pour joindre le Cloud. Sans Wi-Fi, il fonctionne en local uniquement (mode OFFLINE).">
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Nom du réseau (SSID)" className="min-w-[14rem] flex-1">
              <input className="input-field" list="wifi-networks" autoComplete="off" value={data.ssid} onChange={(event) => update({ ssid: event.target.value })} />
            </Field>
            <datalist id="wifi-networks">{networks.map((n) => <option key={n.ssid} value={n.ssid}>{`${n.rssi} dBm${n.open ? ' · ouvert' : ''}`}</option>)}</datalist>
            <Button icon={RefreshCw} loading={scanning} disabled={!found} onClick={scan}>Rechercher les réseaux</Button>
          </div>
          {networks.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {networks.slice(0, 8).map((n) => (
                <button key={n.ssid} type="button" onClick={() => update({ ssid: n.ssid })}
                  className={cx('rounded-full border px-3 py-1 text-caption', data.ssid === n.ssid ? 'border-brand-strong bg-brand-soft text-brand-ink' : 'border-line text-ink-soft hover:border-line-strong')}>
                  {n.ssid} <span className="num text-ink-faint">{n.rssi} dBm</span>
                </button>
              ))}
            </div>
          )}
          <Field label="Mot de passe du Wi-Fi" hint="Vide pour un réseau ouvert. Il n’est pas conservé par l’application.">
            <input className="input-field" type="password" autoComplete="new-password" value={wifiPassword} onChange={(event) => setWifiPassword(event.target.value)} />
          </Field>
          {!found && <Status ok={false}>Couveuse non jointe : reconnectez-vous à son réseau Wi-Fi…</Status>}
          {error && <Alert tone="crit">{error}</Alert>}
        </div>
        <Actions>
          <Button onClick={prev}>Retour</Button>
          {!data.cloudKey.trim() && <Button onClick={() => { update({ ssid: '' }); setWifiPassword(''); next(); }}>Sans Wi-Fi (local uniquement)</Button>}
          <Button variant="primary" disabled={!data.ssid.trim()} onClick={wifiNext}>Suivant</Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'apply') {
    const started = Object.keys(data.results).length > 0;
    body = (
      <Card title={`Configurer « ${data.name.trim()} » en ${data.role === 'master' ? 'MASTER' : 'SLAVE'}`} icon={Router}
        description="Chaque réglage est confirmé par la couveuse. Elle redémarre ensuite avec sa nouvelle configuration.">
        <ul className="space-y-2">
          {operations.map((op) => {
            const state = data.results[op.key];
            return (
              <li key={op.key} className="flex items-center gap-2.5 text-body">
                {state === 'ok' ? <Check className="h-4 w-4 text-ok" /> : state === 'failed' ? <X className="h-4 w-4 text-crit" />
                  : state === 'running' ? <Spinner className="h-4 w-4" /> : <CircleDashed className="h-4 w-4 text-ink-faint" />}
                <span className={state === 'ok' ? 'text-ink' : 'text-ink-soft'}>{op.label}</span>
              </li>
            );
          })}
        </ul>
        {!password && (
          // Page rechargée : les mots de passe ne sont gardés qu'en mémoire.
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Mot de passe de maintenance" required>
              <input className="input-field" type="password" autoComplete="current-password" value={password} onChange={(event) => setPasswordField(event.target.value)} />
            </Field>
            {data.role === 'master' && data.ssid.trim() && (
              <Field label="Mot de passe du Wi-Fi" hint="Vide pour un réseau ouvert.">
                <input className="input-field" type="password" autoComplete="new-password" value={wifiPassword} onChange={(event) => setWifiPassword(event.target.value)} />
              </Field>
            )}
          </div>
        )}
        {data.role === 'slave' && (
          <p className="mt-4 text-caption text-ink-soft">Après son redémarrage, la couveuse s’annonce à son MASTER, qui l’associe automatiquement dès qu’il la reçoit.</p>
        )}
        {error && <Alert tone="crit" className="mt-4">{error}</Alert>}
        <Actions>
          <Button onClick={prev} disabled={busy}>Retour</Button>
          <Button variant="primary" loading={busy} disabled={!password} onClick={apply}>{started && error ? 'Réessayer' : 'Configurer la couveuse'}</Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'back') {
    const isMaster = data.role === 'master';
    body = (
      <Card title="Retour sur votre réseau" icon={Wifi}>
        <div className="space-y-4 text-body text-ink-soft">
          {isMaster && data.ssid.trim() && (
            <p>La couveuse se connecte au Wi-Fi <span className="font-semibold text-ink">« {data.ssid.trim()} »</span> : son point d’accès va disparaître. Reconnectez cet appareil à votre réseau habituel.
              Sur le Wi-Fi de la ferme, indiquez son adresse IP (écran de la couveuse, menu Wi-Fi) dans <span className="text-ink">Connexion au MASTER</span>.</p>
          )}
          {isMaster && !data.ssid.trim() && (
            <p>Ce MASTER fonctionne sans Internet : restez connecté (ou reconnectez-vous) à son Wi-Fi <span className="font-semibold text-ink">{data.device?.ap || 'Couveuse-ESP32-XXXX'}</span> pour le superviser.</p>
          )}
          {!isMaster && (
            <>
              <p>Connectez cet appareil au réseau de son MASTER <span className="font-semibold text-ink">« {chosenMaster?.name || shortId(masterId)} »</span> (son point d’accès ou le Wi-Fi de la ferme).</p>
              {chosenMaster ? (
                association === 'member'
                  ? <Status ok>Couveuse associée à son MASTER.</Status>
                  : <Status ok={false}>{association === 'seen' ? 'Couveuse détectée par le MASTER : association en cours…'
                    : association === 'reachable' ? 'MASTER joint : en attente de la couveuse (redémarrage, quelques secondes)…'
                      : 'En attente du MASTER…'}</Status>
              ) : (
                <p className="text-caption">Le MASTER l’associera automatiquement dès qu’il la recevra.</p>
              )}
            </>
          )}
        </div>
        <Actions>
          {!isMaster && chosenMaster && association !== 'member' && <Button onClick={finish}>Terminer sans attendre</Button>}
          <Button variant="primary" disabled={!isMaster && chosenMaster && association !== 'member'} onClick={finish}>Terminer l’installation</Button>
        </Actions>
      </Card>
    );
  } else {
    body = (
      <Card title="Installation terminée" icon={Check}>
        <div className="space-y-2 text-body text-ink-soft">
          <p>« <span className="text-ink">{data.name.trim()}</span> » est configurée en <RoleBadge role={data.role} />.</p>
          <p className="num text-caption">ID {data.finalId}</p>
          {data.role === 'master' && data.cloudKey === '' && data.results.cloud === 'ok' && <p>Elle apparaîtra dans le Cloud à son premier contact.</p>}
        </div>
        <Actions>
          <Button onClick={reset}>Ajouter une autre couveuse</Button>
          <Button variant="primary" onClick={() => { reset(); navigate('/offline/equipements'); }}>Voir les équipements</Button>
        </Actions>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Ajouter une couveuse"
        description="Le rôle MASTER ou SLAVE se choisit ici, sur place : la couveuse est configurée par son propre Wi-Fi."
        actions={data.step !== 'identity' && data.step !== 'done' ? <Button variant="ghost" onClick={reset}>Recommencer</Button> : <Link to="/offline/equipements" className="text-body text-ink-soft hover:text-ink">Équipements</Link>} />
      <Progress steps={steps} current={data.step} />
      {body}
    </div>
  );
}
