import React, { useEffect, useState } from 'react';

import { KeyRound, Router, Wifi } from 'lucide-react';
import { Link } from 'react-router-dom';

import {
  Badge, Button, Card, ConfirmDialog, EmptyState, Field, notify, PageHeader,
} from '../../components/ui';
import { useLocal } from '../../services/local/LocalContext';
import OnlineModeCard, { hasOnlineRun } from './OnlineModeCard';
import Unlock from './Unlock';

const PRINTABLE = /^[\x20-\x7e]*$/;
// Mêmes règles que le firmware (net.cpp handleApSave) : nom 1-32, mot de passe WPA2 8-63.
const apNameError = (value) => (value && (value.length > 32 || !PRINTABLE.test(value)) ? '1 à 32 caractères, sans accents' : '');
const apPassError = (value) => (value && (value.length < 8 || value.length > 63 || !PRINTABLE.test(value)) ? '8 à 63 caractères, sans accents' : '');

// Point d'accès de la couveuse : nom, mot de passe, ouverture / fermeture.
// (Le passage en ligne, pour toute couveuse, est dans OnlineModeCard.)
function AccessPointCard({ client, info, password, onChanged }) {
  const ap = info?.ap ?? {};
  const wifi = info?.wifi ?? {};
  const viaAp = client?.host?.split(':')[0] === (ap.ip || '192.168.4.1');
  const [apName, setApName] = useState(ap.ssid ?? '');
  const [apPass, setApPass] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(null);
  useEffect(() => { setApName(ap.ssid ?? ''); }, [ap.ssid]);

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

  const nameTrim = apName.trim();
  const apChanged = (nameTrim && nameTrim !== ap.ssid) || apPass;
  const apValid = nameTrim && !apNameError(nameTrim) && !apPassError(apPass);
  const lanHint = wifi.connected ? ' Elle reste joignable par le Wi-Fi de la ferme : l’application la retrouve toute seule.' : '';
  const apState = ap.on
    ? (ap.rescue ? { tone: 'warn', label: 'Ouvert (secours)' } : { tone: 'ok', label: 'Ouvert' })
    : (ap.held_closed ? { tone: 'idle', label: 'Fermé jusqu’au redémarrage' } : { tone: 'idle', label: 'Fermé' });

  const confirmText = {
    close: `Le point d’accès « ${ap.ssid} » est coupé${ap.clients ? ` et ${ap.clients} appareil(s) connecté(s) seront déconnectés` : ''}. Il ne se rouvre pas automatiquement avant le prochain redémarrage (ou depuis l’écran de la couveuse).${viaAp ? ' Cette application y est connectée : elle perdra la couveuse.' : ''}${lanHint}`,
    rename: `Le point d’accès redémarre sous le nom « ${nameTrim} »${apPass ? ' avec le nouveau mot de passe' : ''}. Les appareils connectés devront s’y reconnecter.${viaAp ? ' Reconnectez ce téléphone / ordinateur au nouveau réseau puis revenez dans l’application.' : ''}`,
    reset: `Retour au nom Couveuse-XXXX et au mot de passe d’origine (affiché dans l’écran Wi-Fi de la couveuse). Les appareils connectés devront s’y reconnecter.`,
  };

  const apply = (kind) => {
    if (kind === 'close') return run('ap-toggle', () => client.setAp({ on: '0' }, password), 'Point d’accès fermé');
    if (kind === 'rename') {
      const fields = { ssid: nameTrim };
      if (apPass) fields.password = apPass;
      return run('ap-save', () => client.setAp(fields, password), 'Point d’accès renommé').then((ok) => { if (ok) setApPass(''); });
    }
    if (kind === 'reset') return run('ap-reset', () => client.setAp({ reset: '1' }, password), 'Nom et mot de passe d’origine rétablis');
    return null;
  };

  return (
    <Card title="Point d’accès de la couveuse" icon={Wifi}
      description="Wi-Fi diffusé par la couveuse elle-même : il permet de la piloter sur place, sans Internet.">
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
      </div>

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} variant={confirm === 'close' ? 'danger' : 'primary'}
        title={{
          close: 'Fermer le point d’accès ?', rename: 'Modifier le point d’accès ?', reset: 'Revenir aux valeurs d’origine ?',
        }[confirm] ?? ''}
        confirmLabel="Confirmer"
        message={confirmText[confirm] ?? ''}
        onConfirm={() => { const kind = confirm; setConfirm(null); apply(kind); }} />
    </Card>
  );
}

export default function OfflineReseau() {
  const {
    client, connection, info, password, setPassword, refreshInfo, lastError,
  } = useLocal();

  return (
    <div className="space-y-6">
      <PageHeader title="Mode en ligne et Wi-Fi"
        description="Passez la couveuse connectée en ligne pour la suivre à distance, et réglez le Wi-Fi qu’elle diffuse sur place." />
      {(!client || connection !== 'local_ok' || !info) ? (
        <>
          {hasOnlineRun() && <OnlineModeCard client={client} info={info} password={password} refreshInfo={refreshInfo} resultOnly />}
          <Card>
          <EmptyState icon={Router} title={connection === 'local_connecting' ? 'Connexion à la couveuse…' : 'Couveuse injoignable'}
            description={lastError || 'Connectez ce téléphone au point d’accès de la couveuse (ou au Wi-Fi de la ferme) puis réessayez.'}
            action={<Button as={Link} to="/offline/connexion">Connexion au MASTER</Button>} />
          </Card>
        </>
      ) : (
        <>
          {/* Par le point d'accès de la couveuse : aucun mot de passe (info.maintenance.direct). */}
          {!(password || info.maintenance?.direct) && <Unlock onUnlock={setPassword} />}
          {(password || info.maintenance?.direct) && (
            <>
              <OnlineModeCard client={client} info={info} password={password} refreshInfo={refreshInfo} />
              <AccessPointCard client={client} info={info} password={password} onChanged={async () => { await refreshInfo().catch(() => {}); }} />
            </>
          )}
        </>
      )}
    </div>
  );
}
