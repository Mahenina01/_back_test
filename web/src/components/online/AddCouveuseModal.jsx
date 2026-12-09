import React, { useEffect, useState } from 'react';

import {
  Alert, Button, Field, Modal, notify,
} from '../ui';
import { apiClient } from '../../services/cloud/apiClient';

// Numéro tel que saisi : tirets, espaces et majuscules acceptés (32 caractères 0-9 a-f).
export function couveuseNumber(value) {
  const hex = String(value ?? '').replace(/[\s-]/g, '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(hex) ? hex : null;
}

// Ajout d'une couveuse au compte : son numéro suffit. La couveuse doit être
// en ligne ; le premier compte qui saisit son numéro en devient propriétaire
// (serveur : POST /devices/claim). Ses SLAVES suivent automatiquement.
export default function AddCouveuseModal({ open, onClose, onAdded }) {
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setNumber(''); setName(''); setError(''); } }, [open]);
  const shell = typeof window !== 'undefined' ? window.couveuseShell : null;

  const submit = async (event) => {
    event.preventDefault();
    if (!couveuseNumber(number)) {
      setError('Numéro attendu : 32 chiffres et lettres (a à f), par exemple 6f233a97-67ce-4c74-af1b-8c79fe37877a.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const added = await apiClient.claimIncubator(number.trim(), name.trim() || undefined);
      const slaves = added?.slaves ?? 0;
      notify.success('Couveuse ajoutée', `« ${added?.incubator?.name ?? 'Couveuse'} » est maintenant dans votre compte${slaves ? `, avec ${slaves} SLAVE${slaves > 1 ? 'S' : ''}` : ''}.`);
      onAdded?.(added);
      onClose();
    } catch (err) {
      setError(err.message || 'Ajout impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Ajouter une couveuse"
      description="Entrez le numéro de la couveuse. Elle doit déjà être en ligne."
      footer={(
        <>
          <Button onClick={onClose} disabled={saving}>Annuler</Button>
          <Button variant="primary" type="submit" form="add-couveuse" loading={saving}>Ajouter</Button>
        </>
      )}>
      <form id="add-couveuse" onSubmit={submit} className="space-y-4">
        <Field label="Numéro de la couveuse" error={error} required
          hint="Dans l’application hors ligne, connectée à la couveuse : Système → Numéro → Copier.">
          <input className="input-field num" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            inputMode="text" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value={number}
            onChange={(event) => { setNumber(event.target.value); setError(''); }} />
        </Field>
        <Field label="Nom (facultatif)" hint="Sinon, le nom affiché par la couveuse.">
          <input className="input-field" maxLength={80} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <ol className="list-decimal space-y-1.5 pl-5 text-caption text-ink-soft">
          <li>Sur place, dans l’application hors ligne : <span className="text-ink">Mode en ligne</span>, avec le Wi-Fi de la ferme.</li>
          <li>Copiez son numéro : <span className="text-ink">Système → Numéro</span>.</li>
          <li>Ici, collez le numéro puis <span className="text-ink">Ajouter</span>.</li>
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
