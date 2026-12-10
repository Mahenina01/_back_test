import React, { useState } from 'react';

import {
  Cpu, ExternalLink, LifeBuoy, Power, RotateCcw, Router,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import { RoleBadge } from '../../components/online/IncubatorCard';
import HardwareCheck from '../../components/supervision/HardwareCheck';
import {
  Badge, Button, Card, ConfirmDialog, CopyButton, EmptyState, notify, PageHeader,
} from '../../components/ui';
import { couveuseNumber, formatDuration } from '../../lib/format';
import { platform } from '../../platform';
import { DEFAULT_HOST } from '../../services/local/espClient';
import { useLocal, useLocalCommands } from '../../services/local/LocalContext';
import ModulePicker from './ModulePicker';
import Unlock from './Unlock';
import { useSelectedModule } from './useSelectedModule';

const ROLE_HELP = {
  master: 'Peut avoir des SLAVES : d’autres couveuses reliées à elle sans fil.',
  slave: 'Reliée sans fil à un MASTER, qui la pilote.',
  unconfigured: 'Rôle pas encore choisi : « Ajouter une couveuse », ou « Mode en ligne » pour la mettre en ligne.',
};

function Row({ label, children }) {
  return (
    <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-3 py-2.5">
      <dt className="text-body text-ink-soft">{label}</dt>
      <dd className="min-w-0 break-words text-right text-body text-ink">{children}</dd>
    </div>
  );
}

function Action({
  icon: Icon, title, children, action,
}) {
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-body font-semibold text-ink"><Icon className="h-4 w-4 flex-shrink-0 text-ink-soft" aria-hidden="true" /> {title}</p>
        <p className="mt-1 text-caption text-ink-soft">{children}</p>
      </div>
      <div className="flex-shrink-0">{action}</div>
    </div>
  );
}

// Système de la couveuse connectée (comme l'écran Système de la couveuse) :
// informations, redémarrage, remise à l'état d'usine, portail de secours.
export default function OfflineSysteme() {
  const {
    client, connection, info, password, setPassword, refreshInfo, lastError,
  } = useLocal();
  const [busy, setBusy] = useState('');
  const { module, modules, select } = useSelectedModule();
  const checks = useLocalCommands(module?.uid);
  const [confirm, setConfirm] = useState(null);
  const unlocked = Boolean(password || info?.maintenance?.direct);
  const name = info?.name || 'cette couveuse';

  const run = async (key, work, success) => {
    setBusy(key);
    try {
      await work();
      notify.success(success, 'Reconnectez-vous à elle dans un instant.');
      setTimeout(() => { refreshInfo().catch(() => {}); }, 8000);
    } catch (error) {
      notify.error('Action refusée', error.message);
    } finally {
      setBusy('');
    }
  };

  const reachable = client && connection === 'local_ok' && info;
  const online = info?.role === 'master' && info?.wifi?.connected;
  const inAccount = info?.cloud?.state === 'online';
  const number = info?.number ?? couveuseNumber(info?.hw) ?? info?.id;
  return (
    <div className="space-y-6">
      <PageHeader title="Système" description="La couveuse à laquelle l’application est connectée : état, redémarrage, remise à l’état d’usine, portail de secours et vérification du matériel." />

      {!reachable ? (
        <Card>
          <EmptyState icon={Router} title={connection === 'local_connecting' ? 'Connexion à la couveuse…' : 'Couveuse injoignable'}
            description={lastError || 'Connectez ce téléphone au Wi-Fi de la couveuse (Couveuse-XXXX) ou au Wi-Fi de la ferme, puis réessayez.'}
            action={<Button as={Link} to="/offline/connexion">Connexion au MASTER</Button>} />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title={info.name || 'Couveuse'} icon={Cpu} description={ROLE_HELP[info.role]}>
            <dl className="divide-y divide-line">
              <Row label="Rôle"><RoleBadge role={info.role} /></Row>
              <Row label="Mode en ligne">
                {!online ? <Button as={Link} to="/offline/reseau" size="sm">Passer en ligne</Button>
                  : inAccount ? <Badge tone="ok" size="sm">Visible à distance</Badge>
                    : <Badge tone="warn" size="sm">En ligne, à ajouter à votre compte</Badge>}
              </Row>
              <Row label="Wi-Fi de la couveuse">{info.ap?.on ? info.ap.ssid : 'Fermé'}</Row>
              <Row label="Liaison sans fil">{info.mesh?.radio ? <Badge tone="ok" size="sm">Active</Badge> : <Badge tone="idle" size="sm">Coupée</Badge>}</Row>
              <Row label="Allumée depuis">{formatDuration(info.uptime_s)}</Row>
              <Row label="Version"><span className="num">{info.fw}</span></Row>
            </dl>
            <div className="mt-2 space-y-2 border-t border-line pt-3">
              <p className="text-body text-ink-soft">Numéro de la couveuse</p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="num min-w-0 flex-1 select-all break-all rounded-control border border-line bg-surface-muted p-2.5 text-caption text-ink">{number}</code>
                <CopyButton value={number} />
              </div>
              <p className="text-caption text-ink-soft">
                {inAccount ? 'Elle est dans votre compte en ligne.'
                  : info.role === 'slave' ? 'Une couveuse SLAVE apparaît à distance avec son MASTER, une fois le MASTER ajouté à votre compte.'
                    : 'À saisir dans votre espace en ligne (« Ajouter une couveuse ») pour la voir à distance. Gardez-le pour vous : le premier compte qui le saisit en devient propriétaire.'}
              </p>
            </div>
          </Card>

          <div className="space-y-6">
            {!unlocked && <Unlock onUnlock={setPassword} />}
            <Card title="Entretien" icon={Power}>
              <div className="divide-y divide-line">
                <Action icon={Power} title="Redémarrer"
                  action={<Button loading={busy === 'reboot'} disabled={!unlocked} onClick={() => setConfirm('reboot')}>Redémarrer</Button>}>
                  La régulation reprend toute seule avec les réglages enregistrés.
                </Action>
                <Action icon={RotateCcw} title="Remise à l’état d’usine (formatage)"
                  action={<Button variant="danger" loading={busy === 'factory'} disabled={!unlocked} onClick={() => setConfirm('factory')}>Remettre à l’état d’usine</Button>}>
                  Efface le rôle MASTER/SLAVE, le nom, le Wi-Fi, le point d’accès, les réglages d’incubation, les alarmes et le journal des mesures.
                  Elle redémarre « à configurer ». Son numéro et le réglage de l’écran tactile sont conservés.
                </Action>
              </div>
            </Card>
            <Card title="Portail de secours" icon={LifeBuoy}
              description="Page intégrée à la couveuse, utilisable sans cette application.">
              <Button icon={ExternalLink} onClick={() => platform.openPortal(client?.portalUrl ?? `http://${DEFAULT_HOST}/`)}>Ouvrir le portail de secours</Button>
            </Card>
          </div>
        </div>
      )}

      {module && (
        <div className="space-y-3">
          {modules.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-body text-ink-soft">Couveuse vérifiée</p>
              <ModulePicker modules={modules} value={module.uid} onChange={select} />
            </div>
          )}
          <HardwareCheck
            reading={module.latest}
            readingAt={module.latest?.recorded_at}
            link={module.link}
            role={module.device_role}
            wifi={module.device_role === 'master' && info?.wifi ? { connected: Boolean(info.wifi.connected), rssi: info.wifi.rssi } : undefined}
            send={checks.send}
            commands={checks.commands}
            isBusy={checks.isBusy}
            canTest={module.link === 'local_ok'}
            onRefresh={() => refreshInfo().catch(() => {})}
          />
        </div>
      )}

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} variant={confirm === 'factory' ? 'danger' : 'primary'}
        title={confirm === 'factory' ? `Remettre « ${name} » à l’état d’usine ?` : `Redémarrer « ${name} » ?`}
        confirmLabel={confirm === 'factory' ? 'Tout effacer' : 'Redémarrer'}
        message={confirm === 'factory'
          ? (info?.role === 'master'
            ? 'Tous ses réglages sont effacés et ses SLAVES perdent leur MASTER : il faudra la réinstaller, puis rajouter les SLAVES avec l’assistant. Action définitive.'
            : 'Tous ses réglages sont effacés et elle redémarre en couveuse neuve. Action définitive.')
          : 'La couveuse redémarre (environ 10 secondes) ; la régulation reprend avec ses réglages.'}
        onConfirm={() => {
          const kind = confirm;
          setConfirm(null);
          if (kind === 'factory') run('factory', () => client.factoryReset(password), 'Remise à l’état d’usine : la couveuse redémarre');
          else run('reboot', () => client.reboot(password), 'La couveuse redémarre');
        }} />
    </div>
  );
}
