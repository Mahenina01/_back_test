import React, { useEffect, useState } from 'react';

import { formatNumber, isNum } from '../../lib/format';
import Button from '../ui/Button';
import CommandStatus from '../ui/CommandStatus';
import Field from '../ui/Field';

// Formulaire de consigne (plateformes ONLINE et OFFLINE) : affiche la valeur
// réellement appliquée par le module, jamais celle qui vient d'être saisie.
export default function Setpoint({ label, icon, unit, current, min, max, step, digits, onApply, command, busy, disabled }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (isNum(current) && value === '') setValue(String(current)); }, [current, value]);
  const apply = (event) => {
    event.preventDefault();
    const number = Number(String(value).replace(',', '.'));
    if (!Number.isFinite(number) || number < min || number > max) { setError(`Entre ${min} et ${max} ${unit}.`); return; }
    setError('');
    onApply(digits ? number.toFixed(digits) : String(Math.round(number)));
  };
  const Icon = icon;
  return (
    <form onSubmit={apply} className="rounded-card border border-line p-4">
      <p className="flex items-center gap-2 text-body font-medium text-ink"><Icon className="h-4 w-4 text-ink-soft" /> {label}</p>
      <p className="mt-1 text-caption text-ink-soft">Valeur appliquée par le module : <span className="num text-ink">{isNum(current) ? `${formatNumber(current, digits)} ${unit}` : 'inconnue'}</span></p>
      <div className="mt-3 flex gap-2">
        <Field className="flex-1" error={error} label={<span className="sr-only">{label}</span>}>
          <input type="number" inputMode="decimal" className="input-field num" min={min} max={max} step={step} value={value} onChange={(event) => setValue(event.target.value)} disabled={disabled} />
        </Field>
        <Button type="submit" variant="primary" loading={busy} disabled={disabled}>Appliquer</Button>
      </div>
      <CommandStatus command={command} className="mt-3" />
    </form>
  );
}
