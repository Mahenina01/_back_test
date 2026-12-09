import React, { useState } from 'react';

import {
  Check, RefreshCw, Router, Search, Trash2, Wifi, Wrench,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import {
  Alert, Badge, Button, Card, ConnectionBadge, notify, PageHeader,
} from '../../components/ui';
import { formatRelative } from '../../lib/format';
import { useLocal } from '../../services/local/LocalContext';
import { ConnectionHelp } from './OfflineDashboard';

export default function OfflineConnexion() {
  const {
    findAndConnect, selectMaster, removeMaster, masters, masterUid, connection, lastOk, lastError, journal, syncJournal,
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="MASTER enregistrés" icon={Router} className="lg:col-span-2">
          {masters.length === 0 ? <p className="text-body text-ink-soft">Aucun MASTER enregistré : recherchez-le ci-dessous.</p> : (
            <ul className="divide-y divide-line">
              {masters.map((item) => {
                const active = item.uid === masterUid;
                return (
                  <li key={item.uid ?? item.host} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <p className="flex min-w-0 flex-wrap items-center gap-2 text-body font-medium text-ink">
                      <span className="min-w-0 break-words">{item.name || 'MASTER'}</span>
                      {active && <Badge tone="ok" size="sm" icon={Check}>Affiché</Badge>}
                    </p>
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
          <p className="mt-4 flex items-start gap-2 border-t border-line pt-4 text-caption text-ink-soft">
            <Wrench className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
            <span>
              Détails de la couveuse, redémarrage, état d’usine et portail de secours : page{' '}
              <Link className="font-medium text-brand-ink underline" to="/offline/systeme">Système</Link>.
            </span>
          </p>
        </Card>

        <Card title="Journal du MASTER" icon={RefreshCw} description="Mesures enregistrées par le MASTER (une par minute, ~40 h), importées sur cet appareil.">
          <p className="text-body text-ink-soft">
            {journal ? <>Dernière importation {formatRelative(journal.at)} : <span className="num text-ink">{journal.imported}</span> mesure(s).</> : 'Pas encore importé.'}
          </p>
          {journal?.error && <Alert tone="warn" className="mt-3">{journal.error}</Alert>}
          <Button className="mt-4" icon={RefreshCw} loading={syncing} disabled={connection !== 'local_ok'}
            onClick={async () => { setSyncing(true); await syncJournal(); setSyncing(false); }}>Importer maintenant</Button>
        </Card>
      </div>
    </div>
  );
}
