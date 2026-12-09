import React, { useEffect, useRef, useState } from 'react';

import {
  Check, CircleDashed, Globe, Plug, RefreshCw, Router, ShieldCheck, Wifi, X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Alert, Button, Card, Field, notify, PageHeader, Spinner,
} from '../../components/ui';
import { cx, shortId, signalLabel } from '../../lib/format';
import { platform } from '../../platform';
import { createEspClient, DEFAULT_HOST } from '../../services/local/espClient';
import { useLocal } from '../../services/local/LocalContext';
import {
  apNameError, apPassError, defaultMaster, flow, randomKey, suggestApName, validInstallKey,
} from './wizardModel';

// Assistant d'installation d'une couveuse, sur le modèle du projet de référence
// (« Installer un module ») :
//   rôle et nom → mise sous tension → connexion à son point d'accès →
//   (MASTER : réseau de l'installation et Wi-Fi de la ferme) → configuration →
//   retour sur le réseau du MASTER.
// L'utilisateur ne saisit ni clé, ni identifiant : la clé de l'installation est
// générée pour le premier MASTER puis transmise par l'application aux SLAVES ;
// le SLAVE demande son MASTER, qui l'associe automatiquement (son identifiant
// et son adresse MAC suffisent).
// Aucun mot de passe de maintenance : l'application parle à chaque couveuse par
// son propre point d'accès, ce que le firmware accepte sans mot de passe.
// SLAVE : sur le Wi-Fi du MASTER → sur celui de la nouvelle couveuse → retour
// sur le Wi-Fi du MASTER, qui l'associe.

const STATE_KEY = 'couveuse.ajout';  // reprise si la page se recharge pendant l'installation
const AP_PASSWORD_HINT = 'couveuse123';
const TITLES = {
  identity: 'Couveuse', power: 'Alimentation', connect: 'Connexion', network: 'Réseau', apply: 'Configuration', back: 'Retour', done: 'Terminé',
};

const EMPTY = {
  step: 'identity',
  name: '',
  role: 'master',
  masterId: '',      // SLAVE : MASTER de rattachement
  host: DEFAULT_HOST,
  apName: '',        // MASTER : nouveau nom du point d'accès (vide : inchangé)
  apPassSet: false,  // un nouveau mot de passe du point d'accès a été saisi
  ssid: '',          // MASTER : Wi-Fi de la ferme (vide : hors ligne)
  wifiPassSet: false,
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
  const [apPassword, setApPassword] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [storedKey, setStoredKey] = useState(null);                      // null : lecture en cours
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(null);      // /api/info de la couveuse jointe
  const [networks, setNetworks] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [watch, setWatch] = useState(null);      // étape « Retour » : état vu sur le réseau
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(STATE_KEY, JSON.stringify(data)); } catch { /* non mémorisé */ }
  }, [data]);
  useEffect(() => {
    local.getInstallKey()
      .then((key) => { if (alive.current) setStoredKey(validInstallKey(key) ? key.trim().toLowerCase() : ''); })
      .catch(() => { if (alive.current) setStoredKey(''); });
  }, []);  // lecture unique au chargement

  const update = (patch) => setData((current) => ({ ...current, ...patch }));
  const steps = flow(data);
  const go = (step) => { setError(''); update({ step }); window.scrollTo?.(0, 0); };
  const next = () => go(steps[steps.indexOf(data.step) + 1]);
  const prev = () => go(steps[Math.max(0, steps.indexOf(data.step) - 1)]);
  const reset = (role = 'master') => {
    try { sessionStorage.removeItem(STATE_KEY); } catch { /* idem */ }
    setFound(null); setWatch(null); setApPassword(''); setWifiPassword(''); setError('');
    setData({ ...EMPTY, role });
  };

  const knownMasters = local.masters.filter((item) => item.uid);
  const masterId = data.masterId || defaultMaster(knownMasters, local.masterUid);
  const chosenMaster = knownMasters.find((item) => item.uid === masterId) || null;
  const isMaster = data.role === 'master';
  // Point d'accès de la couveuse : aucun mot de passe. Celui de la session n'est
  // envoyé que s'il a été saisi ailleurs (accès par le Wi-Fi de la ferme).
  const maintenance = local.password || '';
  const refused = (err) => (err.status === 401
    ? 'La couveuse demande un mot de passe : connectez cet appareil directement à son Wi-Fi (point d’accès), pas au Wi-Fi de la ferme.'
    : err.message);

  // ---------------------------------------------------------------- Étape 1 : rôle et nom
  const identityNext = async () => {
    const name = data.name.trim();
    if (name.length < 2 || new TextEncoder().encode(name).length > 24 || /["\\]/.test(name)) {
      setError('Nom : 2 à 24 caractères, sans guillemet.');
      return;
    }
    if (isMaster) {
      // Premier MASTER : clé de l'installation créée ici, mémorisée sur cet appareil.
      if (!storedKey) {
        const key = randomKey();
        await local.setInstallKey(key).catch(() => {});
        setStoredKey(key);
      }
      if (!data.apName) update({ apName: suggestApName(name) });
      next();
      return;
    }
    // SLAVE : l'appareil est sur le Wi-Fi du MASTER. L'application le reconnaît
    // et lui demande la clé de l'installation, sans rien faire saisir.
    setBusy(true);
    setError('');
    try {
      await platform.ensureLocalNetwork();
      let master = chosenMaster;
      if (!master) {
        const info = await createEspClient(DEFAULT_HOST).getInfo().catch(() => null);
        if (info?.role !== 'master') {
          throw new Error(knownMasters.length > 1
            ? 'Choisissez le MASTER auquel relier cette couveuse.'
            : 'MASTER introuvable : connectez cet appareil au Wi-Fi du MASTER, puis réessayez.');
        }
        master = { uid: String(info.id).toLowerCase(), host: DEFAULT_HOST, name: info.name };
        await local.rememberMaster(master);
      }
      const answer = await createEspClient(master.host).getMeshKey(maintenance).catch((err) => {
        if (storedKey) return null;  // MASTER hors de portée : clé déjà connue ici
        throw new Error(err.status === 401 ? refused(err)
          : `MASTER « ${master.name || 'MASTER'} » injoignable : connectez cet appareil à son Wi-Fi, puis réessayez.`);
      });
      if (answer) {
        if (!validInstallKey(answer.key)) throw new Error('Le MASTER n’a pas de clé d’installation : terminez d’abord son installation.');
        const key = answer.key.toLowerCase();
        await local.setInstallKey(key).catch(() => {});
        setStoredKey(key);
      }
      update({ masterId: master.uid });
      next();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- Étape 3 : recherche de la couveuse
  const client = (() => { try { return createEspClient(data.host); } catch { return null; } })();
  const searching = data.step === 'connect' || data.step === 'network';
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

  const stillOnMaster = found && knownMasters.find((item) => item.uid === found.id);

  const connectNext = () => {
    if (!found) return;
    update({ device: { id: found.id, name: found.name, ap: found.ap?.ssid ?? '', role: found.role } });
    next();
  };

  // ---------------------------------------------------------------- Étape 4 (MASTER) : réseau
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
  const networkNext = () => {
    if (apNameError(data.apName)) { setError(`Nom du réseau : ${apNameError(data.apName)}.`); return; }
    if (apPassError(apPassword)) { setError(`Mot de passe du réseau : ${apPassError(apPassword)}.`); return; }
    if (data.ssid.trim() && wifiPassword && wifiPassword.length < 8) { setError('Mot de passe du Wi-Fi de la ferme : 8 caractères minimum.'); return; }
    update({ apPassSet: Boolean(apPassword), wifiPassSet: Boolean(data.ssid.trim() && wifiPassword) });
    next();
  };

  // ---------------------------------------------------------------- Étape 5 : configuration
  const apName = data.apName.trim();
  const apChange = isMaster && ((apName && apName !== data.device?.ap) || data.apPassSet);
  const operations = [
    { key: 'name', label: `Nom « ${data.name.trim()} »` },
    { key: 'mesh', label: 'Liaison sans fil sécurisée de l’installation' },
    ...(apChange ? [{ key: 'ap', label: `Réseau de l’installation « ${apName || data.device?.ap} »` }] : []),
    ...(isMaster && data.ssid.trim() ? [{ key: 'wifi', label: `Mode en ligne : Wi-Fi « ${data.ssid.trim()} »` }] : []),
    { key: 'role', label: isMaster ? 'Rôle MASTER' : `Rôle SLAVE de « ${chosenMaster?.name || shortId(masterId)} »` },
    { key: 'reboot', label: 'Redémarrage de la couveuse' },
  ];
  // Page rechargée : les mots de passe Wi-Fi ne sont gardés qu'en mémoire.
  const missing = {
    ap: isMaster && data.apPassSet && !apPassword,
    wifi: isMaster && data.wifiPassSet && !wifiPassword,
  };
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
      const key = (await local.getInstallKey().catch(() => '')) || storedKey;
      if (!validInstallKey(key)) throw new Error('Clé de l’installation introuvable sur cet appareil : recommencez l’assistant.');
      await step('name', () => client.setIdentity({ name: data.name.trim() }, maintenance));
      await step('mesh', () => client.setMeshKey(key.trim().toLowerCase(), maintenance));
      if (apChange) {
        // Appliqué au redémarrage : le point d'accès ne coupe pas pendant l'assistant.
        const fields = { later: '1' };
        if (apName && apName !== data.device?.ap) fields.ssid = apName;
        if (apPassword) fields.password = apPassword;
        await step('ap', () => client.setAp(fields, maintenance));
      }
      if (isMaster && data.ssid.trim()) await step('wifi', () => client.setWifi(data.ssid.trim(), wifiPassword, maintenance));
      let restarting = false;
      await step('role', async () => {
        const answer = await client.setRole(data.role, maintenance, isMaster ? undefined : masterId);
        restarting = Boolean(answer.restarting);
      });
      await step('reboot', async () => { if (!restarting) await client.reboot(maintenance); });
      const finalId = data.device?.id;
      if (isMaster) await local.rememberMaster({ uid: finalId, host: data.host, name: data.name.trim() });
      update({ finalId });
      setApPassword('');
      setWifiPassword('');
      await wait(1200);
      if (alive.current) go('back');
    } catch (err) {
      setError(refused(err));
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- Étape 6 : retour sur le réseau
  // SLAVE : son MASTER l'associe dès qu'il la reçoit. MASTER hors ligne : il
  // revient sur son point d'accès (nouveau nom éventuel).
  const watching = data.step === 'back' && (isMaster ? !data.ssid.trim() : Boolean(chosenMaster));
  useEffect(() => {
    if (!watching) return undefined;
    let stopped = false;
    let timer = null;
    const poll = async () => {
      try {
        await platform.ensureLocalNetwork();
        if (isMaster) {
          const info = await createEspClient(data.host).getInfo();
          if (!stopped) setWatch(info.id === data.finalId && info.role === 'master' ? 'ok' : 'other');
        } else {
          const organisation = await createEspClient(chosenMaster.host).getModules();
          const member = organisation.members?.find((item) => item.id === data.finalId);
          const seen = organisation.detected?.find((item) => item.id === data.finalId);
          if (!stopped) setWatch(member ? 'ok' : seen ? 'seen' : 'reachable');
        }
      } catch {
        if (!stopped) setWatch('unreachable');
      }
      if (!stopped) timer = setTimeout(poll, 3000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [watching, data.finalId]);

  const finish = async () => {
    if (isMaster) await local.selectMaster(data.finalId).catch(() => {});
    else if (chosenMaster) await local.selectMaster(chosenMaster.uid).catch(() => {});
    go('done');
  };

  // ---------------------------------------------------------------- Rendu
  let body = null;
  if (data.step === 'identity') {
    body = (
      <Card title="Ajouter une couveuse" icon={Router}
        description="Choisissez son rôle et donnez-lui un nom. Rien n’est encore envoyé à la couveuse.">
        <div className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-body font-medium text-ink">Rôle de la couveuse</legend>
            <Choice name="role" value="master" checked={isMaster} onChange={() => update({ role: 'master' })} title="Première couveuse (MASTER)">
              Elle crée le réseau de l’installation. Les autres couveuses s’y relient sans fil ; elle peut aussi se connecter au Wi-Fi de la ferme pour être suivie en ligne.
            </Choice>
            <Choice name="role" value="slave" checked={!isMaster} onChange={() => update({ role: 'slave' })} title="Couveuse supplémentaire (SLAVE)">
              Reliée sans fil au MASTER de l’installation, qui la pilote et la relaie. Aucun Wi-Fi ni clé à saisir.
            </Choice>
          </fieldset>

          <Field label="Nom de la couveuse" required hint="Affiché sur son écran, par le MASTER et en ligne (24 caractères).">
            <input className="input-field" maxLength={24} autoComplete="off" placeholder="ex. Bâtiment A" value={data.name}
              onChange={(event) => update({ name: event.target.value })} />
          </Field>

          {!isMaster && (knownMasters.length === 0 ? (
            <Alert tone="info" title="Connectez-vous au Wi-Fi du MASTER">
              Dans les réglages Wi-Fi de cet appareil, rejoignez le réseau de votre MASTER, puis appuyez sur « Commencer » :
              l’application le reconnaît toute seule. Pas encore de MASTER ? Installez d’abord la première couveuse.
            </Alert>
          ) : (
            <div className="space-y-3 rounded-card border border-line p-3">
              {knownMasters.length > 1 ? (
                <Field label="MASTER de l’installation" required>
                  <select className="input-field" value={masterId} onChange={(event) => update({ masterId: event.target.value })}>
                    <option value="">— Choisir —</option>
                    {knownMasters.map((item) => <option key={item.uid} value={item.uid}>{item.name || 'MASTER'}</option>)}
                  </select>
                </Field>
              ) : (
                <p className="flex flex-wrap items-center gap-2 text-body text-ink">
                  <Check className="h-4 w-4 text-ok" /> Elle sera reliée au MASTER <span className="font-semibold">« {chosenMaster?.name || 'MASTER'} »</span>
                </p>
              )}
              <p className="text-caption text-ink-soft">Restez connecté au Wi-Fi de ce MASTER pour commencer : rien à saisir, l’application s’occupe du reste.</p>
            </div>
          ))}

          {error && <Alert tone="crit">{error}</Alert>}
        </div>
        <Actions>
          <Button variant="primary" loading={busy} disabled={storedKey === null} onClick={identityNext}>
            Commencer l’installation
          </Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'power') {
    body = (
      <Card title="Mise sous tension" icon={Plug}>
        <div className="space-y-3 text-body text-ink-soft">
          <p>Branchez la couveuse et mettez-la sous tension.</p>
          <p>Une couveuse neuve affiche <span className="num font-semibold text-ink">A CONFIGURER</span> (écran Système) et ouvre automatiquement son point d’accès Wi-Fi.</p>
          <p className="text-caption">Couveuse déjà utilisée ? Ouvrez son point d’accès depuis le Dashboard de son écran (bouton <span className="text-ink">POINT D’ACCES</span>) : l’assistant la reconfigure, sans mot de passe.</p>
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
            <span className="font-semibold">Couveuse-XXXX</span> — mot de passe <code className="num">{AP_PASSWORD_HINT}</code>
            <br /><span className="text-caption text-ink-soft">XXXX est propre à chaque couveuse. Revenez ensuite dans l’application.</span>
          </p>
          {platform.kind === 'web' && window.location.protocol === 'https:' && (
            <Alert tone="warn" title="Navigateur internet">Le navigateur ne peut pas joindre la couveuse : utilisez l’application sur téléphone ou ordinateur.</Alert>
          )}
          {found
            ? stillOnMaster
              ? <Alert tone="warn" title={`Vous êtes encore connecté à « ${stillOnMaster.name || found.name} »`}>Connectez cet appareil au Wi-Fi de la NOUVELLE couveuse.</Alert>
              : (
                <div className="rounded-card border border-ok/40 bg-ok-soft/40 p-3">
                  <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-ink"><Check className="h-4 w-4 text-ok" /> Couveuse détectée : {found.ap?.ssid || found.name} <RoleBadge role={found.role} /></p>
                </div>
              )
            : <Status ok={false}>Recherche de la couveuse… Une fois connecté à son réseau, elle apparaît ici automatiquement.</Status>}
          {error && <Alert tone="crit">{error}</Alert>}
        </div>
        <Actions>
          <Button onClick={prev}>Retour</Button>
          <Button variant="primary" loading={busy} disabled={!found || Boolean(stillOnMaster)} onClick={connectNext}>Suivant</Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'network') {
    body = (
      <Card title="Réseau du MASTER" icon={ShieldCheck}>
        <div className="space-y-5">
          <section className="space-y-3">
            <p className="flex items-center gap-2 text-body font-semibold text-ink"><ShieldCheck className="h-4 w-4 text-ink-soft" /> Réseau de l’installation</p>
            <p className="text-caption text-ink-soft">
              Le MASTER diffuse ce Wi-Fi pour piloter les couveuses sans Internet. Remplacez le mot de passe par défaut
              (<code className="num">{AP_PASSWORD_HINT}</code>) : sinon n’importe qui à proximité peut s’y connecter.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nom du réseau" error={apNameError(data.apName)}>
                <input className="input-field" maxLength={32} autoComplete="off" spellCheck={false} value={data.apName}
                  placeholder={data.device?.ap} onChange={(event) => update({ apName: event.target.value })} />
              </Field>
              <Field label="Nouveau mot de passe" hint="8 caractères minimum. Vide : mot de passe actuel." error={apPassError(apPassword)}>
                <input className="input-field" type="password" maxLength={63} autoComplete="new-password" value={apPassword}
                  onChange={(event) => setApPassword(event.target.value)} />
              </Field>
            </div>
          </section>

          <section className="space-y-3 border-t border-line pt-4">
            <p className="flex items-center gap-2 text-body font-semibold text-ink"><Globe className="h-4 w-4 text-ink-soft" /> Mode en ligne (facultatif)</p>
            <p className="text-caption text-ink-soft">Le MASTER se connecte à la box de la ferme pour être suivi depuis Internet. Laissez vide pour un fonctionnement local uniquement.</p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Wi-Fi de la ferme" className="min-w-[14rem] flex-1">
                <input className="input-field" list="wifi-networks" autoComplete="off" value={data.ssid} onChange={(event) => update({ ssid: event.target.value })} />
              </Field>
              <datalist id="wifi-networks">{networks.map((n) => <option key={n.ssid} value={n.ssid}>{`${signalLabel(n.rssi)}${n.open ? ' · sans mot de passe' : ''}`}</option>)}</datalist>
              <Button icon={RefreshCw} loading={scanning} disabled={!found} onClick={scan}>Rechercher</Button>
            </div>
            {networks.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {networks.slice(0, 8).map((n) => (
                  <button key={n.ssid} type="button" onClick={() => update({ ssid: n.ssid })}
                    className={cx('rounded-full border px-3 py-1 text-caption', data.ssid === n.ssid ? 'border-brand-strong bg-brand-soft text-brand-ink' : 'border-line text-ink-soft hover:border-line-strong')}>
                    {n.ssid} <span className="text-ink-faint">{signalLabel(n.rssi)}</span>
                  </button>
                ))}
              </div>
            )}
            {data.ssid.trim() && (
              <Field label="Mot de passe du Wi-Fi de la ferme" hint="Vide pour un réseau ouvert. Il n’est pas conservé par l’application.">
                <input className="input-field" type="password" autoComplete="new-password" value={wifiPassword} onChange={(event) => setWifiPassword(event.target.value)} />
              </Field>
            )}
          </section>
          {!found && <Status ok={false}>Couveuse non jointe : reconnectez-vous à son réseau Wi-Fi…</Status>}
          {error && <Alert tone="crit">{error}</Alert>}
        </div>
        <Actions>
          <Button onClick={prev}>Retour</Button>
          <Button variant="primary" onClick={networkNext}>Suivant</Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'apply') {
    const started = Object.keys(data.results).length > 0;
    const blocked = missing.ap || missing.wifi;
    body = (
      <Card title={`Configurer « ${data.name.trim()} » en ${isMaster ? 'MASTER' : 'SLAVE'}`} icon={Router}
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
        {blocked && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {missing.ap && (
              <Field label="Nouveau mot de passe du réseau" required error={apPassError(apPassword)}>
                <input className="input-field" type="password" autoComplete="new-password" value={apPassword} onChange={(event) => setApPassword(event.target.value)} />
              </Field>
            )}
            {missing.wifi && (
              <Field label="Mot de passe du Wi-Fi de la ferme" required>
                <input className="input-field" type="password" autoComplete="new-password" value={wifiPassword} onChange={(event) => setWifiPassword(event.target.value)} />
              </Field>
            )}
          </div>
        )}
        {!isMaster && (
          <p className="mt-4 text-caption text-ink-soft">Après son redémarrage, la couveuse appelle son MASTER, qui la reconnaît et l’associe automatiquement.</p>
        )}
        {error && <Alert tone="crit" className="mt-4">{error}</Alert>}
        <Actions>
          <Button onClick={prev} disabled={busy}>Retour</Button>
          <Button variant="primary" loading={busy} disabled={blocked} onClick={apply}>
            {started && error ? 'Réessayer' : `Configurer en ${isMaster ? 'MASTER' : 'SLAVE'}`}
          </Button>
        </Actions>
      </Card>
    );
  } else if (data.step === 'back') {
    const network = apName || data.device?.ap || 'Couveuse-XXXX';
    const waitingSlave = !isMaster && chosenMaster && watch !== 'ok';
    body = (
      <Card title="Retour sur votre réseau" icon={Wifi}>
        <div className="space-y-4 text-body text-ink-soft">
          {isMaster && data.ssid.trim() && (
            <p>Le MASTER redémarre et se connecte au Wi-Fi <span className="font-semibold text-ink">« {data.ssid.trim()} »</span>.
              Reconnectez cet appareil à ce Wi-Fi, puis touchez <span className="text-ink">Rechercher le MASTER</span> dans « Connexion au MASTER » : l’application le retrouve toute seule.</p>
          )}
          {isMaster && !data.ssid.trim() && (
            <>
              <p>Le MASTER redémarre. Connectez cet appareil à son réseau <span className="font-semibold text-ink">« {network} »</span>
                {data.apPassSet ? ' avec le nouveau mot de passe' : ''}.</p>
              {watch === 'ok' ? <Status ok>MASTER joint sur son réseau.</Status> : <Status ok={false}>En attente du MASTER…</Status>}
            </>
          )}
          {!isMaster && (
            <>
              <p>Reconnectez cet appareil au réseau du MASTER <span className="font-semibold text-ink">« {chosenMaster?.name || 'MASTER'} »</span>.</p>
              {watch === 'ok' ? <Status ok>Couveuse reliée à son MASTER.</Status>
                : <Status ok={false}>{watch === 'seen' ? 'Couveuse détectée par le MASTER : association en cours…'
                  : watch === 'reachable' ? 'MASTER joint : la couveuse redémarre et l’appelle (quelques secondes)…'
                    : 'En attente du MASTER…'}</Status>}
            </>
          )}
        </div>
        <Actions>
          {waitingSlave && <Button onClick={finish}>Terminer sans attendre</Button>}
          <Button variant="primary" disabled={Boolean(waitingSlave)} onClick={finish}>Terminer l’installation</Button>
        </Actions>
      </Card>
    );
  } else {
    body = (
      <Card title="Installation terminée" icon={Check}>
        <div className="space-y-2 text-body text-ink-soft">
          <p>« <span className="text-ink">{data.name.trim()}</span> » est configurée en <RoleBadge role={data.role} />.</p>
          {isMaster
            ? <p>Ajoutez maintenant les autres couveuses : choisissez « Couveuse supplémentaire (SLAVE) », sans clé ni identifiant à saisir.</p>
            : <p>Elle est pilotée par son MASTER et apparaît dans « Mes couveuses ».</p>}
        </div>
        <Actions>
          <Button onClick={() => reset('slave')}>Ajouter une couveuse SLAVE</Button>
          <Button variant="primary" onClick={() => { reset(); navigate('/offline/couveuses'); }}>Voir mes couveuses</Button>
        </Actions>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Ajouter une couveuse"
        description="La couveuse est configurée sur place, par son propre Wi-Fi."
        actions={data.step !== 'identity' && data.step !== 'done' ? <Button variant="ghost" onClick={() => reset(data.role)}>Recommencer</Button> : null} />
      <Progress steps={steps} current={data.step} />
      {body}
    </div>
  );
}
