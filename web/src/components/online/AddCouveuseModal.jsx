import React, { useEffect, useState } from 'react';

import {
  Alert, Button, Field, Modal, notify, Spinner,
} from '../ui';
import { cx, formatNumber } from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';

// Numéro tel que saisi : « INCUB-A1B2C3 » (minuscules, espaces et absence de
// tiret acceptés). L'ancien numéro long (32 caractères 0-9 a-f) reste accepté.
export function typedCouveuseNumber(value) {
  const text = String(value ?? '').trim();
  const short = /^(?:INCUB[\s-]*)?([0-9A-F]{6})$/i.exec(text);
  if (short) return `INCUB-${short[1].toUpperCase()}`;
  const hex = text.replace(/[\s-]/g, '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(hex) ? hex : null;
}

const temperatures = (profile) => `${formatNumber(profile.temperature_min, 1)}–${formatNumber(profile.temperature_max, 1)} °C`;

// Profil d'incubation : une carte par profil du compte, et « Plus tard ».
function ProfileChoice({ profiles, loading, value, onChange }) {
  const option = (key, selected, title, detail, onSelect) => (
    <button key={key} type="button" role="radio" aria-checked={selected} onClick={onSelect}
      className={cx('rounded-card border p-3 text-left transition-colors',
        selected ? 'border-brand bg-brand-soft ring-1 ring-brand' : 'border-line bg-surface hover:bg-surface-muted')}>
      <span className="block text-body font-medium text-ink">{title}</span>
      <span className="mt-0.5 block text-caption text-ink-soft">{detail}</span>
    </button>
  );
  return (
    <fieldset className="space-y-2">
      <legend className="text-body font-medium text-ink">Profil d’incubation</legend>
      <p className="text-caption text-ink-soft">L’incubation démarre aujourd’hui avec ce profil, dès l’ajout. Modifiable ensuite dans Supervision.</p>
      {loading ? <div className="flex justify-center py-4"><Spinner /></div> : (
        <div role="radiogroup" aria-label="Profil d’incubation" className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
          {profiles.map((profile) => option(profile.id, value === profile.id, profile.nom,
            `${profile.duree_jours} jours · ${temperatures(profile)} · ${profile.humidite_phase1} % puis ${profile.humidite_phase2} %`,
            () => onChange(profile.id)))}
          {option('later', !value, 'Plus tard', 'Aucune incubation pour l’instant', () => onChange(null))}
        </div>
      )}
    </fieldset>
  );
}

// Ajout d'une couveuse au compte : son numéro suffit. La couveuse doit être
// en ligne ; le premier compte qui saisit son numéro en devient propriétaire
// (serveur : POST /devices/claim). Ses SLAVES suivent automatiquement. Un
// profil d'incubation peut être choisi : l'incubation démarre dès l'ajout.
export default function AddCouveuseModal({ open, onClose, onAdded }) {
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [profiles, setProfiles] = useState([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [profileId, setProfileId] = useState(null);
  useEffect(() => {
    if (!open) return undefined;
    setNumber(''); setName(''); setError(''); setProfileId(null);
    let alive = true;
    setProfilesLoading(true);
    apiClient.getProfiles()
      .then((items) => { if (alive) setProfiles(items ?? []); })
      .catch(() => { if (alive) setProfiles([]); })
      .finally(() => { if (alive) setProfilesLoading(false); });
    return () => { alive = false; };
  }, [open]);
  const shell = typeof window !== 'undefined' ? window.couveuseShell : null;

  const submit = async (event) => {
    event.preventDefault();
    const typed = typedCouveuseNumber(number);
    if (!typed) {
      setError('Numéro attendu : INCUB- suivi de 6 chiffres et lettres, par exemple INCUB-A1B2C3.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const added = await apiClient.claimIncubator(typed, name.trim() || undefined);
      const slaves = added?.slaves ?? 0;
      notify.success('Couveuse ajoutée', `« ${added?.incubator?.name ?? 'Couveuse'} » est maintenant dans votre compte${slaves ? `, avec ${slaves} SLAVE${slaves > 1 ? 'S' : ''}` : ''}.`);
      const profile = profiles.find((item) => item.id === profileId);
      if (profile && added?.incubator?.id) {
        try {
          await apiClient.startCycle(added.incubator.id, profile.id);
          notify.success('Incubation démarrée', `Profil « ${profile.nom} », ${profile.duree_jours} jours.`);
        } catch (err) {
          notify.error('Incubation non démarrée', `${err.message || 'Erreur inconnue.'} Démarrez-la depuis Supervision.`);
        }
      }
      onAdded?.(added);
      onClose();
    } catch (err) {
      setError(err.message || 'Ajout impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Ajouter une couveuse" size="lg"
      description="Entrez le numéro de la couveuse. Elle doit déjà être en ligne."
      footer={(
        <>
          <Button onClick={onClose} disabled={saving}>Annuler</Button>
          <Button variant="primary" type="submit" form="add-couveuse" loading={saving}>Ajouter</Button>
        </>
      )}>
      <form id="add-couveuse" onSubmit={submit} className="space-y-4">
        <Field label="Numéro de la couveuse" error={error} required
          hint="Affiché sur l’écran de la couveuse (INCUB-…) et dans l’application hors ligne : Système → Numéro.">
          <input className="input-field num" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            inputMode="text" placeholder="INCUB-A1B2C3" maxLength={64} value={number}
            onChange={(event) => { setNumber(event.target.value); setError(''); }} />
        </Field>
        <Field label="Nom (facultatif)" hint="Sinon, le nom affiché par la couveuse.">
          <input className="input-field" maxLength={80} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <ProfileChoice profiles={profiles} loading={profilesLoading} value={profileId} onChange={setProfileId} />
        <ol className="list-decimal space-y-1.5 pl-5 text-caption text-ink-soft">
          <li>Sur place, dans l’application hors ligne : <span className="text-ink">Mode en ligne</span>, avec le Wi-Fi de la ferme.</li>
          <li>Relevez son numéro <span className="text-ink">INCUB-…</span>, affiché sur l’écran de la couveuse.</li>
          <li>Ici, saisissez ce numéro puis <span className="text-ink">Ajouter</span>.</li>
        </ol>
        <Alert tone="info" title="Une couveuse, un seul compte">
          Le premier compte qui ajoute une couveuse en devient propriétaire : aucun autre compte ne pourra l’ajouter. Ses SLAVES apparaissent automatiquement.
        </Alert>
        {shell?.openSetup && (
          <p className="text-caption text-ink-soft">
            Couveuse neuve, pas encore installée ?{' '}
            <button type="button" className="font-medium text-brand-ink hover:underline" onClick={() => shell.openSetup()}>Ouvrir l’assistant d’installation</button>
          </p>
        )}
      </form>
    </Modal>
  );
}
