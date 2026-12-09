import React, { useEffect, useRef, useState } from 'react';

import {
  Check, Globe, Loader2, Search, X,
} from 'lucide-react';

import {
  Alert, Badge, Button, Card, ConfirmDialog, CopyButton, Field, notify,
} from '../../components/ui';
import { couveuseNumber, cx, signalLabel } from '../../lib/format';

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const TRY_TIMEOUT_MS = 70000;

// Dernier essai, gardé hors du composant : pendant l'essai le téléphone peut
// perdre la couveuse (changement de canal, redémarrage) et la page masquer la
// carte ; le suivi continue et le résultat reste affiché au retour.
let lastRun = null;
export const hasOnlineRun = () => Boolean(lastRun);

// Ce que « passer en ligne » change, selon le rôle actuel de la couveuse.
const ROLE_TEXT = {
  master: {
    intro: 'La couveuse se connecte au Wi-Fi de la ferme : ses mesures, et celles de ses SLAVES, sont visibles à distance dans votre espace en ligne.',
    confirm: (ssid) => `La couveuse rejoint le Wi-Fi « ${ssid} ». Son point d’accès reste ouvert pendant l’essai.`,
  },
  unconfigured: {
    intro: 'La couveuse se connecte au Wi-Fi de la ferme pour être suivie à distance. Elle devient MASTER : une couveuse qui peut avoir des SLAVES (d’autres couveuses reliées sans fil).',
    confirm: (ssid) => `La couveuse essaie le Wi-Fi « ${ssid} ». S’il répond, elle devient MASTER et redémarre, connectée à Internet. Sinon, rien ne change.`,
  },
  slave: {
    intro: 'Cette couveuse est SLAVE : ses mesures passent déjà par son MASTER. Pour la voir à distance sans rien changer, passez plutôt son MASTER en ligne. Vous pouvez aussi la passer en ligne elle-même : elle quitte alors son MASTER et devient MASTER à son tour.',
    confirm: (ssid) => `La couveuse essaie le Wi-Fi « ${ssid} ». S’il répond, elle quitte son MASTER, devient MASTER (indépendante) et redémarre, connectée à Internet. Sinon, rien ne change.`,
  },
};

// État de la liaison avec l'espace en ligne (firmware : cloud.state).
const CLOUD_BADGE = {
  online: { tone: 'ok', label: 'Visible à distance' },
  waiting: { tone: 'warn', label: 'À ajouter à votre compte' },
  connecting: { tone: 'idle', label: 'Connexion à l’espace en ligne…' },
  refused: { tone: 'crit', label: 'Numéro refusé : utilisé par une autre couveuse' },
};

// Dernière étape, dans l'espace en ligne : le numéro suffit (aucune clé).
export function AddToAccount({ number }) {
  return (
    <div className="space-y-2 rounded-card border border-line bg-surface-muted/60 p-3">
      <p className="text-body font-medium text-ink">Pour la voir à distance, ajoutez-la à votre compte avec son numéro :</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <code className="num min-w-0 flex-1 select-all break-all rounded-control border border-line bg-surface p-2.5 text-caption text-ink">{number}</code>
        <CopyButton value={number} />
      </div>
      <p className="text-caption text-ink-soft">
        Espace en ligne → « Ajouter une couveuse » → saisissez ce numéro (il est aussi affiché sur l’écran de la couveuse). Le premier compte qui l’ajoute en devient propriétaire ; ses SLAVES suivent.
      </p>
    </div>
  );
}

function Step({ state, children }) {
  return (
    <li className="flex items-start gap-2.5 text-body">
      {state === 'ok' ? <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-ok" />
        : state === 'failed' ? <X className="mt-0.5 h-4 w-4 flex-shrink-0 text-crit" />
          : state === 'running' ? <Loader2 className="mt-0.5 h-4 w-4 flex-shrink-0 animate-spin text-ink-soft" aria-hidden="true" />
            : <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-line-strong" />}
      <span className={cx('min-w-0', state === 'ok' ? 'text-ink' : 'text-ink-soft')}>{children}</span>
    </li>
  );
}

// Passage en ligne de la couveuse connectée, quel que soit son rôle (firmware :
// POST /api/online). Elle essaie d'abord le Wi-Fi de la ferme, point d'accès
// ouvert ; une couveuse qui n'est pas MASTER le devient ensuite et redémarre.
// Mauvais mot de passe : son rôle ne change pas.
export default function OnlineModeCard({
  client, info, password, refreshInfo, resultOnly = false,
}) {
  const wifi = info?.wifi ?? {};
  const role = ROLE_TEXT[info?.role] ? info.role : 'unconfigured';
  const isMaster = role === 'master';
  const cloudState = info?.cloud?.state;
  const number = info?.number ?? couveuseNumber(info?.hw);
  const [ssid, setSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [networks, setNetworks] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [run, setRunState] = useState(() => lastRun);  // { ssid, becomesMaster, state: trying | ok | failed | lost }
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const setRun = (value) => {
    lastRun = value;
    if (alive.current) setRunState(value);
  };
  useEffect(() => { if (wifi.ssid && !ssid) setSsid(wifi.ssid); }, [wifi.ssid]);

  const wifiError = wifiPass && wifiPass.length < 8 ? '8 caractères minimum (vide : Wi-Fi sans mot de passe)' : '';
  const ready = ssid.trim() && !wifiError && !(run?.state === 'trying');
  const online = isMaster && wifi.connected;

  const scan = async () => {
    setScanning(true);
    try {
      setNetworks(await client.scanNetworks());
    } catch (error) {
      notify.error('Recherche impossible', error.message);
    } finally {
      setScanning(false);
    }
  };

  const start = async () => {
    setConfirm(false);
    const target = ssid.trim();
    const attempt = { ssid: target, becomesMaster: !isMaster, state: 'trying' };
    setRun(attempt);
    try {
      await client.goOnline({ ssid: target, password: wifiPass }, password);
    } catch (error) {
      setRun(null);
      notify.error('Passage en ligne refusé', error.message);
      return;
    }
    setWifiPass('');
    // Suivi de l'essai : refreshInfo mémorise aussi, sans l'afficher, l'adresse
    // obtenue sur le Wi-Fi de la ferme (l'application la retrouvera ensuite).
    // Le suivi continue même si la carte est masquée entre-temps.
    const started = Date.now();
    let misses = 0;
    let result = 'lost';
    while (Date.now() - started < TRY_TIMEOUT_MS) {
      await wait(1500);
      try {
        const current = await refreshInfo();
        misses = 0;
        const state = current?.wifi?.try;
        if (state === 'ok' || (state !== 'trying' && current?.wifi?.connected && current?.wifi?.ssid === target)) { result = 'ok'; break; }
        if (state === 'failed') { result = 'failed'; break; }
      } catch {
        // Le téléphone peut perdre un instant le point d'accès quand la couveuse
        // se cale sur le canal de la box : on attend qu'il revienne.
        misses += 1;
        if (misses >= 12) break;
      }
    }
    setRun({ ...attempt, state: result });
    if (result === 'ok') notify.success('Couveuse en ligne', `Wi-Fi « ${target} » joint${attempt.becomesMaster ? ' : elle redémarre en MASTER' : ''}.`);
    else if (result === 'failed') notify.error('Wi-Fi injoignable', `« ${target} » ne répond pas : rien n’a changé sur la couveuse.`);
  };

  const text = ROLE_TEXT[role];
  return (
    <Card title="Mode en ligne" icon={Globe} description={resultOnly ? undefined : text.intro}>
      <div className="space-y-4">
        <p className={cx('flex flex-wrap items-center gap-2 text-body text-ink', (resultOnly || run) && 'hidden')}>
          État :
          {online
            ? <Badge tone="ok" size="sm">{`Connectée au Wi-Fi « ${wifi.ssid} »`}</Badge>
            : <Badge tone="idle" size="sm">Hors ligne</Badge>}
          {online && CLOUD_BADGE[cloudState] && <Badge tone={CLOUD_BADGE[cloudState].tone} size="sm">{CLOUD_BADGE[cloudState].label}</Badge>}
        </p>
        {online && !run && !resultOnly && cloudState !== 'online' && cloudState !== 'off' && number && <AddToAccount number={number} />}

        {run ? (
          <div className="space-y-3 rounded-card border border-line p-3">
            <ul className="space-y-2">
              <Step state={run.state === 'trying' ? 'running' : run.state === 'failed' || run.state === 'lost' ? 'failed' : 'ok'}>
                {run.state === 'trying' ? `Connexion au Wi-Fi « ${run.ssid} »… (jusqu’à une minute)`
                  : run.state === 'failed' ? `Le Wi-Fi « ${run.ssid} » ne répond pas`
                    : run.state === 'lost' ? 'La couveuse ne répond plus' : `Wi-Fi « ${run.ssid} » joint`}
              </Step>
              {run.becomesMaster && (
                <Step state={run.state === 'ok' ? 'ok' : 'idle'}>{run.state === 'ok' ? 'Elle devient MASTER : redémarrage lancé' : 'Elle deviendra MASTER et redémarrera'}</Step>
              )}
            </ul>
            {run.state === 'ok' && (
              <Alert tone="ok" title="La couveuse est en ligne">
                {run.becomesMaster
                  ? `Elle redémarre en MASTER, connectée au Wi-Fi « ${run.ssid} ». Reconnectez ce téléphone au Wi-Fi « ${run.ssid} » : l’application la retrouvera toute seule.`
                  : `Elle est connectée au Wi-Fi « ${run.ssid} ».`}
                {cloudState === 'online' ? ' Ses mesures sont visibles dans votre espace en ligne.' : ''}
              </Alert>
            )}
            {run.state === 'ok' && cloudState !== 'online' && number && <AddToAccount number={number} />}
            {run.state === 'failed' && (
              <Alert tone="crit" title="Wi-Fi injoignable">
                Vérifiez le nom du Wi-Fi et son mot de passe, et que la box est à portée, puis réessayez. Rien n’a changé sur la couveuse.
              </Alert>
            )}
            {run.state === 'lost' && (
              <Alert tone="warn" title="Plus de réponse">
                Elle redémarre peut-être déjà. Reconnectez ce téléphone à son Wi-Fi (Couveuse-XXXX) ou au Wi-Fi de la ferme pour vérifier son état.
              </Alert>
            )}
            {run.state !== 'trying' && <div className="flex justify-end"><Button size="sm" onClick={() => setRun(null)}>Fermer</Button></div>}
          </div>
        ) : resultOnly ? null : (
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (ready) setConfirm(true); }}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Wi-Fi de la ferme" className="min-w-0">
                <input className="input-field" list="online-wifi-networks" autoComplete="off" spellCheck={false}
                  value={ssid} onChange={(event) => setSsid(event.target.value)} />
              </Field>
              <datalist id="online-wifi-networks">
                {networks.map((n) => <option key={n.ssid} value={n.ssid}>{`${signalLabel(n.rssi)}${n.open ? ' · sans mot de passe' : ''}`}</option>)}
              </datalist>
              <Field label="Mot de passe du Wi-Fi" error={wifiError} className="min-w-0">
                <input className="input-field" type="password" autoComplete="off" value={wifiPass} onChange={(event) => setWifiPass(event.target.value)} />
              </Field>
            </div>
            {networks.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {networks.slice(0, 8).map((n) => (
                  <button key={n.ssid} type="button" onClick={() => setSsid(n.ssid)}
                    className={cx('max-w-full truncate rounded-full border px-3 py-1 text-caption', ssid === n.ssid ? 'border-brand-strong bg-brand-soft text-brand-ink' : 'border-line text-ink-soft hover:border-line-strong')}>
                    {n.ssid} <span className="text-ink-faint">{signalLabel(n.rssi)}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" icon={Search} loading={scanning} onClick={scan}>Rechercher les Wi-Fi</Button>
              <Button type="submit" variant="primary" icon={Globe} disabled={!ready}>{online ? 'Changer de Wi-Fi' : 'Passer en ligne'}</Button>
            </div>
          </form>
        )}
      </div>

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} variant="primary"
        title={isMaster ? 'Passer la couveuse en ligne ?' : `Passer « ${info?.name || 'cette couveuse'} » en ligne ?`}
        confirmLabel="Passer en ligne"
        message={text.confirm(ssid.trim())}
        onConfirm={start} />
    </Card>
  );
}
