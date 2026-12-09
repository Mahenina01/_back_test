import React, { useState } from 'react';

import {
  Check, ExternalLink, LifeBuoy, RefreshCw, Router, Search, Trash2, Wifi,
} from 'lucide-react';

import {
  Alert, Badge, Button, Card, ConnectionBadge, notify, PageHeader,
} from '../../components/ui';
import { RoleBadge } from '../../components/online/IncubatorCard';
import { formatDuration, formatRelative } from '../../lib/format';
import { platform } from '../../platform';
import { DEFAULT_HOST } from '../../services/local/espClient';
import { useLocal } from '../../services/local/LocalContext';
import { ConnectionHelp } from './OfflineDashboard';

function Row({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-body text-ink-soft">{label}</dt>
      <dd className="min-w-0 truncate text-right text-body text-ink">{children}</dd>
    </div>
  );
}

export default function OfflineConnexion() {
  const {
    findAndConnect, selectMaster, removeMaster, masters, masterUid, connection, info, lastOk, lastError, journal, syncJournal, client,
  } = useLocal();
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Aucune adresse à saisir : l'application cherche le MASTER toute seule.
  const search = async () => {
    setError('');
    setTesting(true);
    try {
      const moduleInfo = await findAndConnect();
      notify.success('MASTER trouvé', moduleInfo.name || 'MASTER');
    } catch (err) {
      setError(err.message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Connexion au MASTER" description="L’application retrouve toute seule vos MASTER, par leur Wi-Fi ou par celui de la ferme. Plusieurs MASTER peuvent être enregistrés." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="MASTER enregistrés" icon={Router} className="lg:col-span-2">
          {masters.length === 0 ? <p className="text-body text-ink-soft">Aucun MASTER enregistré : recherchez-le ci-dessous.</p> : (
            <ul className="divide-y divide-line">
              {masters.map((item) => {
                const active = item.uid === masterUid;
                return (
                  <li key={item.uid ?? item.host} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-body font-medium text-ink">
                        {item.name || 'MASTER'} {active && <Badge tone="ok" size="sm" icon={Check}>Affiché</Badge>}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {!active && item.uid && <Button size="sm" onClick={() => selectMaster(item.uid)}>Afficher</Button>}
                      <Button size="icon-sm" variant="danger-ghost" aria-label={`Retirer ${item.name || 'ce MASTER'}`}
                        onClick={() => removeMaster(item.uid)}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="Trouver un MASTER" icon={Wifi}>
          <div className="space-y-4">
            <p className="text-body text-ink-soft">Connectez cet appareil au Wi-Fi du MASTER (<span className="text-ink">Couveuse-XXXX</span>) ou au Wi-Fi de la ferme, puis lancez la recherche.</p>
            <Button variant="primary" icon={Search} loading={testing} onClick={search}>Rechercher le MASTER</Button>
            {error && <Alert tone="crit">{error}</Alert>}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-caption text-ink-soft">
            État : <ConnectionBadge link={connection} size="sm" />
            {lastOk ? <span>dernière réception {formatRelative(lastOk)}</span> : null}
          </div>
          {connection === 'local_unreachable' && <Alert tone="crit" className="mt-3" title="MASTER injoignable">{lastError}</Alert>}
          {connection !== 'local_ok' && <div className="mt-4"><ConnectionHelp /></div>}
        </Card>

        <Card title="Couveuse jointe" icon={Router}>
          {!info ? <p className="text-body text-ink-soft">Informations disponibles une fois le MASTER joint.</p> : (
            <dl className="divide-y divide-line">
              <Row label="Rôle"><RoleBadge role={info.role} /></Row>
              <Row label="Nom">{info.name || '—'}</Row>
              <Row label="Numéro de la couveuse"><span className="num select-all" title={info.id}>{info.id || 'non annoncé (ancienne version)'}</span></Row>
              <Row label="Version"><span className="num">{info.fw}</span></Row>
              <Row label="Allumé depuis">{formatDuration(info.uptime_s)}</Row>
              <Row label="Wi-Fi de l’exploitation">{info.wifi?.connected ? <Badge tone="ok" size="sm">{info.wifi.ssid}</Badge> : <Badge tone="idle" size="sm">Non connecté</Badge>}</Row>
              <Row label="Point d’accès">{info.ap?.on ? <span className="num">{info.ap.ssid}</span> : 'Fermé'}</Row>
              <Row label="Empreinte de la clé réseau"><span className="num">{info.mesh?.fingerprint || 'absente'}</span></Row>
            </dl>
          )}
        </Card>

        <Card title="Journal du MASTER" icon={RefreshCw} description="Mesures enregistrées par le MASTER (une par minute, ~40 h), importées sur cet appareil.">
          <p className="text-body text-ink-soft">
            {journal ? <>Dernière importation {formatRelative(journal.at)} : <span className="num text-ink">{journal.imported}</span> mesure(s).</> : 'Pas encore importé.'}
          </p>
          {journal?.error && <Alert tone="warn" className="mt-3">{journal.error}</Alert>}
          <Button className="mt-4" icon={RefreshCw} loading={syncing} disabled={connection !== 'local_ok'}
            onClick={async () => { setSyncing(true); await syncJournal(); setSyncing(false); }}>Importer maintenant</Button>
        </Card>

        <Card title="Portail de secours" icon={LifeBuoy} description="Page intégrée à la couveuse, utilisable sans cette application : Wi-Fi, MASTER/SLAVE, mise à jour, diagnostic, redémarrage, remise à l’état d’usine.">
          <Button icon={ExternalLink} onClick={() => platform.openPortal(client?.portalUrl ?? `http://${DEFAULT_HOST}/`)}>Ouvrir le portail de secours</Button>
        </Card>
      </div>
    </div>
  );
}
