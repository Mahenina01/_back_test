import React, { useEffect, useState } from 'react';

import {
  Check, ExternalLink, LifeBuoy, Plus, RefreshCw, Router, Trash2, Wifi,
} from 'lucide-react';

import {
  Alert, Badge, Button, Card, ConnectionBadge, Field, notify, PageHeader,
} from '../../components/ui';
import { RoleBadge } from '../../components/online/IncubatorCard';
import { formatDuration, formatRelative, shortId } from '../../lib/format';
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
    host, addMaster, selectMaster, removeMaster, masters, masterUid, connection, info, lastOk, lastError, journal, syncJournal, client,
  } = useLocal();
  const [value, setValue] = useState(host ?? DEFAULT_HOST);
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  useEffect(() => { if (host) setValue(host); }, [host]);

  const test = async (event) => {
    event.preventDefault();
    setError('');
    setTesting(true);
    try {
      const moduleInfo = await addMaster(value);
      notify.success(
        moduleInfo.role === 'master' ? 'MASTER enregistré' : 'Couveuse SLAVE jointe',
        `${moduleInfo.name || ''} · ID ${shortId(moduleInfo.id)} · firmware ${moduleInfo.fw}`,
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Connexion au MASTER" description="L’application communique directement avec les MASTER sur le réseau local : point d’accès de la couveuse ou Wi-Fi de l’exploitation. Plusieurs MASTER peuvent être enregistrés." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="MASTER enregistrés" icon={Router} className="lg:col-span-2">
          {masters.length === 0 ? <p className="text-body text-ink-soft">Aucun MASTER enregistré : ajoutez-en un ci-dessous.</p> : (
            <ul className="divide-y divide-line">
              {masters.map((item) => {
                const active = item.uid === masterUid && item.host === host;
                return (
                  <li key={item.uid ?? item.host} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-body font-medium text-ink">
                        {item.name || 'MASTER'} {active && <Badge tone="ok" size="sm" icon={Check}>Affiché</Badge>}
                      </p>
                      <p className="num text-caption text-ink-soft">{item.host}{item.uid ? ` · ID ${shortId(item.uid)}` : ' · identifiant inconnu'}</p>
                    </div>
                    <div className="flex gap-2">
                      {!active && item.uid && <Button size="sm" onClick={() => selectMaster(item.uid)}>Afficher</Button>}
                      <Button size="icon-sm" variant="danger-ghost" aria-label={`Retirer ${item.name || item.host}`}
                        onClick={() => removeMaster(item.uid)}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="Ajouter un MASTER" icon={Wifi}>
          <form onSubmit={test} className="space-y-4">
            <Field label="Adresse IP ou nom local" hint="Point d’accès de la couveuse : 192.168.4.1. Seules les adresses du réseau local sont acceptées." error={error}>
              <input className="input-field num" value={value} onChange={(event) => setValue(event.target.value)} inputMode="url" autoComplete="off" spellCheck={false} />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" variant="primary" icon={Plus} loading={testing}>Tester et ajouter</Button>
              <Button type="button" onClick={() => setValue(DEFAULT_HOST)}>Point d’accès (192.168.4.1)</Button>
            </div>
          </form>
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-caption text-ink-soft">
            État : <ConnectionBadge link={connection} size="sm" />
            {lastOk ? <span>dernière réception {formatRelative(lastOk)}</span> : null}
          </div>
          {connection === 'local_unreachable' && <Alert tone="crit" className="mt-3" title="MASTER injoignable">{lastError}</Alert>}
          {connection !== 'local_ok' && <div className="mt-4"><ConnectionHelp host={host ?? DEFAULT_HOST} /></div>}
        </Card>

        <Card title="Couveuse jointe" icon={Router}>
          {!info ? <p className="text-body text-ink-soft">Informations disponibles une fois le MASTER joint.</p> : (
            <dl className="divide-y divide-line">
              <Row label="Rôle"><RoleBadge role={info.role} /></Row>
              <Row label="Nom">{info.name || '—'}</Row>
              <Row label="CLOUD_INCUBATOR_ID"><span className="num select-all" title={info.id}>{info.id || 'non annoncé (firmware ancien)'}</span></Row>
              <Row label="Firmware"><span className="num">{info.fw}</span></Row>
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

        <Card title="Portail de secours" icon={LifeBuoy} description="Page intégrée au MASTER, utilisable sans cette application : Wi-Fi, réseau MASTER/SLAVE, mise à jour, diagnostic, redémarrage.">
          <p className="num text-body text-ink">{client?.portalUrl ?? `http://${DEFAULT_HOST}/`}</p>
          <Button className="mt-4" icon={ExternalLink} onClick={() => platform.openPortal(client?.portalUrl ?? `http://${DEFAULT_HOST}/`)}>Ouvrir le portail</Button>
        </Card>
      </div>
    </div>
  );
}
