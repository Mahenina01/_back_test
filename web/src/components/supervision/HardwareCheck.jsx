import React, { useMemo, useState } from 'react';

import {
  AlertTriangle, CheckCircle2, CircleHelp, RefreshCw, Stethoscope, XCircle,
} from 'lucide-react';

import { hardwareCheck } from '../../lib/hardwareCheck';
import {
  Badge, Button, Card, CommandStatus,
} from '../ui';

const LOOK = {
  ok: { icon: CheckCircle2, color: 'text-ok', tone: 'ok', label: 'OK' },
  warn: { icon: AlertTriangle, color: 'text-warn', tone: 'warn', label: 'À surveiller' },
  fail: { icon: XCircle, color: 'text-crit', tone: 'crit', label: 'Problème' },
  unknown: { icon: CircleHelp, color: 'text-ink-soft', tone: 'idle', label: 'Inconnu' },
};

// Phrase affichée quand un test échoue (la couveuse renvoie seulement « échec »).
const TEST_FAILED = {
  heater: 'La température n’a pas monté : vérifiez la résistance, son relais et son alimentation.',
  humidifier: 'L’humidité n’a pas monté : vérifiez l’humidificateur, son relais et l’eau.',
  fan: 'Le ventilateur n’a pas pu être lancé.',
  motor: 'Le plateau n’a pas atteint la fin de course : vérifiez le moteur, ce qui bloque le plateau et les contacts.',
};
const TEST_DONE = {
  heater: 'La température a monté : chauffage en état de marche.',
  humidifier: 'L’humidité a monté : humidificateur en état de marche.',
  fan: 'Ventilateur lancé 15 s : l’avez-vous entendu ?',
  motor: 'Fin de course atteinte : moteur et plateau en état de marche.',
};

// Vérification du matériel d'une couveuse : diagnostic à partir de la
// dernière mesure, et tests réels des appareils (ordres envoyés à la couveuse).
export default function HardwareCheck({
  reading, readingAt, link, role, wifi, send, commands, isBusy, canTest, onRefresh, className,
}) {
  const [refreshing, setRefreshing] = useState(false);
  const result = useMemo(() => hardwareCheck({
    reading, readingAt, link, role, wifi,
  }), [reading, readingAt, link, role, wifi]);
  const summary = result.status === 'ok' ? 'Tout est en ordre'
    : result.counts.fail ? `${result.counts.fail} problème${result.counts.fail > 1 ? 's' : ''}`
      : result.counts.warn ? `${result.counts.warn} point${result.counts.warn > 1 ? 's' : ''} à surveiller` : 'Informations incomplètes';

  const refresh = async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try { await onRefresh(); } finally { setRefreshing(false); }
  };
  const runTest = (entry) => {
    const [actuator, action] = entry.test;
    send(`test-${entry.key}`, actuator, action, { label: `Test : ${entry.label}`, timeoutMs: 180000 }).catch(() => {});
  };

  return (
    <Card title="Vérification du matériel" icon={Stethoscope} className={className}
      description="Capteurs, appareils, liaison et Wi-Fi, d’après la dernière mesure. « Tester » fait réellement fonctionner l’appareil."
      actions={onRefresh && <Button size="sm" icon={RefreshCw} loading={refreshing} onClick={refresh}>Revérifier</Button>}>
      <div className="mb-4 flex items-center gap-2">
        <Badge tone={LOOK[result.status].tone} dot>{summary}</Badge>
      </div>
      <div className="space-y-5">
        {result.groups.map((group) => (
          <section key={group.key}>
            <h3 className="mb-1 text-caption font-semibold uppercase tracking-wide text-ink-soft">{group.title}</h3>
            <ul className="divide-y divide-line">
              {group.items.map((entry) => {
                const look = LOOK[entry.status];
                const Icon = look.icon;
                const command = commands?.[`test-${entry.key}`];
                const busy = isBusy?.(`test-${entry.key}`);
                return (
                  <li key={entry.key} className="py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Icon className={`mt-0.5 h-5 w-5 flex-shrink-0 ${look.color}`} aria-label={look.label} />
                        <div className="min-w-0">
                          <p className="text-body font-medium text-ink">{entry.label}</p>
                          <p className="text-caption text-ink-soft">{entry.text}</p>
                          {entry.advice && <p className={`mt-0.5 text-caption ${entry.status === 'fail' ? 'text-crit' : 'text-warn'}`}>{entry.advice}</p>}
                        </div>
                      </div>
                      {entry.test && (
                        <Button size="sm" loading={busy} disabled={!canTest || busy} onClick={() => runTest(entry)} title={entry.testHint}>
                          Tester
                        </Button>
                      )}
                    </div>
                    {entry.test && !command && <p className="ml-7 mt-1 text-caption text-ink-faint">{entry.testHint}</p>}
                    {command && (
                      <div className="ml-7 mt-2 space-y-1">
                        <CommandStatus command={command} compact />
                        {command.status === 'acknowledged' && <p className="text-caption text-ok">{TEST_DONE[entry.key]}</p>}
                        {(command.status === 'failed' || command.status === 'expired') && <p className="text-caption text-crit">{TEST_FAILED[entry.key]}</p>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {!canTest && <p className="mt-4 text-caption text-ink-soft">Tests indisponibles : la couveuse doit être joignable.</p>}
    </Card>
  );
}
