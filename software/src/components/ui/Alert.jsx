import React from 'react';

import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from 'lucide-react';

import { cx } from '../../lib/format';

const TONES = {
  info: { box: 'border-info/25 bg-info-soft', icon: Info, color: 'text-info' },
  ok: { box: 'border-ok/25 bg-ok-soft', icon: CheckCircle2, color: 'text-ok' },
  warn: { box: 'border-warn/30 bg-warn-soft', icon: AlertTriangle, color: 'text-warn' },
  crit: { box: 'border-crit/30 bg-crit-soft', icon: OctagonAlert, color: 'text-crit' },
};

// Bandeau d'information contextuel (erreur, avertissement, succès...).
export default function Alert({ tone = 'info', title, children, action, className, icon }) {
  const style = TONES[tone] || TONES.info;
  const Icon = icon || style.icon;
  return (
    <div role={tone === 'crit' ? 'alert' : 'status'} className={cx('flex flex-col gap-3 rounded-card border px-4 py-3 sm:flex-row sm:items-center', style.box, className)}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon className={cx('mt-0.5 h-5 w-5 flex-shrink-0', style.color)} strokeWidth={1.9} aria-hidden="true" />
        <div className="min-w-0 text-body text-ink">
          {title && <p className="font-semibold">{title}</p>}
          {children && <div className={cx(title && 'mt-0.5', 'text-ink-soft')}>{children}</div>}
        </div>
      </div>
      {action && <div className="flex-shrink-0 sm:ml-auto">{action}</div>}
    </div>
  );
}
