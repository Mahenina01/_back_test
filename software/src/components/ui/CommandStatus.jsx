import React from 'react';

import { CheckCircle2, CircleDashed, Loader2, XCircle } from 'lucide-react';

import { cx } from '../../lib/format';

const LABELS = {
  pending: 'En attente',
  delivered: 'Transmise au MASTER',
  received: 'Reçue par le module',
  executing: 'En cours d’exécution',
  acknowledged: 'Exécutée',
  failed: 'Échec',
  expired: 'Expirée',
};
const STEPS = ['pending', 'delivered', 'received', 'executing', 'acknowledged'];

// Progression d'une commande : chaque étape n'apparaît qu'une fois confirmée.
export default function CommandStatus({ command, className, compact = false }) {
  if (!command) return null;
  const { status, error, detail } = command;
  const failed = status === 'failed' || status === 'expired';
  const done = status === 'acknowledged';
  const Icon = done ? CheckCircle2 : failed ? XCircle : status === 'pending' ? CircleDashed : Loader2;
  const stepIndex = STEPS.indexOf(status);
  return (
    <div role="status" aria-live="polite" className={cx('text-caption', className)}>
      <p className={cx('flex items-center gap-1.5 font-medium', done ? 'text-ok' : failed ? 'text-crit' : 'text-ink')}>
        <Icon className={cx('h-3.5 w-3.5 flex-shrink-0', !done && !failed && status !== 'pending' && 'animate-spin')} aria-hidden="true" />
        {LABELS[status] ?? status}
      </p>
      {!compact && !failed && (
        <div className="mt-1.5 flex gap-1" aria-hidden="true">
          {STEPS.map((step, index) => (
            <span key={step} className={cx('h-1 flex-1 rounded-full', index <= stepIndex ? (done ? 'bg-ok' : 'bg-brand-strong') : 'bg-surface-sunken')} />
          ))}
        </div>
      )}
      {(error || detail) && failed && <p className="mt-1 text-crit">{error || detail}</p>}
    </div>
  );
}
