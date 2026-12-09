import React, { useState } from 'react';

import { Lock } from 'lucide-react';

import { Button, Card, Field } from '../../components/ui';

// Mot de passe de maintenance : exigé par la couveuse pour toute modification,
// gardé en mémoire le temps de la session.
export default function Unlock({ onUnlock }) {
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
