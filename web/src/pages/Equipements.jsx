import React, { useCallback, useEffect, useState } from 'react';

import { Copy, KeyRound, Plus, RefreshCw, Router, Trash2 } from 'lucide-react';

import Card from '../components/Card';
import ConfirmDialog from '../components/ConfirmDialog';
import { useIncubator } from '../context/IncubatorContext';
import { apiClient } from '../services/apiClient';

const MAC_PATTERN = /^[0-9A-F]{12}$/;
const normalizeMac = (value) => value.replace(/[\s:-]/g, '').toUpperCase();

function formatSeen(value) {
  if (!value) return 'jamais';
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return `il y a ${seconds} s`;
  if (seconds < 3600) return `il y a ${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `il y a ${Math.round(seconds / 3600)} h`;
  return new Date(value).toLocaleString('fr-FR');
}

function OnlineBadge({ online }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${online ? 'text-emerald-600' : 'text-[var(--color-ink-soft)]'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-gray-400'}`} />
      {online ? 'En ligne' : 'Hors ligne'}
    </span>
  );
}

// La clé n'est renvoyée qu'une fois par l'API : elle doit être copiée maintenant.
function KeyPanel({ secret, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret.key);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Card className="border-amber-500/50">
      <div className="space-y-2 text-sm">
        <p className="font-medium text-[var(--color-ink)]">
          Clé du MASTER {secret.hardwareId} — affichée une seule fois
        </p>
        <p className="text-[var(--color-ink-soft)]">
          Copiez-la dans <code>CLOUD_DEVICE_KEY</code> (src/cloud_secrets.h) puis reflashez le MASTER
          (<code>pio run -e master -t upload</code>). Elle ne pourra plus être relue : en cas de perte, générez-en une nouvelle.
        </p>
        <div className="flex gap-2 items-center">
          <code className="flex-1 break-all rounded bg-[var(--color-surface-2,#0001)] p-2 text-xs">{secret.key}</code>
          <button type="button" onClick={copy} className="btn-secondary flex items-center gap-1 px-3 py-2 text-sm">
            <Copy className="w-4 h-4" /> {copied ? 'Copiée' : 'Copier'}
          </button>
        </div>
        <button type="button" onClick={onClose} className="btn-primary px-3 py-1.5 text-sm">J’ai copié la clé</button>
      </div>
    </Card>
  );
}

export default function Equipements() {
  const { incubators, loadIncubators } = useIncubator();
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ hardware_id: '', name: '', incubator_id: '' });
  const [secret, setSecret] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setDevices(await apiClient.getDevices());
      setError('');
    } catch (err) {
      setError(err.message || 'Impossible de charger les équipements.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => clearInterval(timer);
  }, [refresh]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
      await loadIncubators?.();
    } catch (err) {
      setError(err.message || 'Opération impossible.');
    } finally {
      setBusy(false);
    }
  };

  const register = (event) => {
    event.preventDefault();
    const hardwareId = normalizeMac(form.hardware_id);
    if (!MAC_PATTERN.test(hardwareId)) {
      setError('Adresse MAC invalide : 12 caractères hexadécimaux (affichée au démarrage du MASTER).');
      return;
    }
    run(async () => {
      const created = await apiClient.registerMaster({
        hardware_id: hardwareId,
        name: form.name.trim() || undefined,
        incubator_id: form.incubator_id || undefined,
      });
      setSecret({ hardwareId, key: created.device_key });
      setForm({ hardware_id: '', name: '', incubator_id: '' });
    });
  };

  const assign = (device, incubatorId) => run(() => apiClient.updateDevice(device.id, { incubator_id: incubatorId || null }));

  const executeConfirmed = () => {
    const pending = confirm;
    setConfirm(null);
    if (pending.type === 'rotate') {
      run(async () => {
        const rotated = await apiClient.rotateDeviceKey(pending.device.id);
        setSecret({ hardwareId: pending.device.hardware_id, key: rotated.device_key });
      });
    } else {
      run(() => apiClient.deleteDevice(pending.device.id));
    }
  };

  const takenIncubators = new Set(devices.map((device) => device.incubator_id).filter(Boolean));
  const incubatorOptions = (device) => (
    <select
      className="input-field px-2 py-1.5 text-sm text-[var(--color-ink)]"
      value={device.incubator_id ?? ''}
      disabled={busy}
      onChange={(event) => assign(device, event.target.value)}
    >
      <option value="">— aucune couveuse —</option>
      {incubators.map((incubator) => (
        <option
          key={incubator.id}
          value={incubator.id}
          disabled={takenIncubators.has(incubator.id) && incubator.id !== device.incubator_id}
        >
          {incubator.nom ?? incubator.name}
        </option>
      ))}
    </select>
  );

  const masters = devices.filter((device) => device.role === 'master');
  const slavesOf = (master) => devices.filter((device) => device.gateway_id === master.id);

  const row = (device, isMaster) => (
    <div key={device.id} className={`flex flex-wrap items-center gap-3 py-2 ${isMaster ? '' : 'pl-6 border-l border-[var(--color-line)]'}`}>
      <div className="min-w-48">
        <div className="text-sm font-medium text-[var(--color-ink)]">
          {isMaster ? 'MASTER' : 'SLAVE'} {device.name ? `· ${device.name}` : ''}
        </div>
        <div className="text-xs text-[var(--color-ink-soft)] font-mono">{device.hardware_id}</div>
      </div>
      <OnlineBadge online={device.online} />
      <span className="text-xs text-[var(--color-ink-soft)]">vu {formatSeen(device.last_seen_at)}</span>
      {device.fw_version && <span className="text-xs text-[var(--color-ink-soft)]">fw {device.fw_version}</span>}
      <div className="flex-1" />
      {incubatorOptions(device)}
      {isMaster && (
        <button
          type="button"
          title="Nouvelle clé (l’ancienne est révoquée immédiatement)"
          className="btn-secondary p-2"
          disabled={busy}
          onClick={() => setConfirm({ type: 'rotate', device })}
        >
          <KeyRound className="w-4 h-4" />
        </button>
      )}
      <button
        type="button"
        title="Retirer ce module du compte"
        className="btn-secondary p-2"
        disabled={busy}
        onClick={() => setConfirm({ type: 'delete', device })}
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--color-ink)]">Équipements</h1>
          <p className="text-[var(--color-ink-soft)] mt-1 text-sm">
            Le MASTER relaie ses SLAVES vers le serveur. Chaque couveuse continue de fonctionner seule sans Internet.
          </p>
        </div>
        <button type="button" onClick={refresh} className="btn-secondary flex items-center gap-2 px-3 py-2 text-sm">
          <RefreshCw className="w-4 h-4" /> Actualiser
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-[var(--color-ink)]">{error}</div>
      )}
      {secret && <KeyPanel secret={secret} onClose={() => setSecret(null)} />}

      <Card>
        <form onSubmit={register} className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-2 w-full text-sm font-medium text-[var(--color-ink)]">
            <Router className="w-4 h-4" /> Enregistrer un MASTER
          </div>
          <label className="text-xs text-[var(--color-ink-soft)]">
            Adresse MAC
            <input
              className="input-field block px-3 py-2 text-sm text-[var(--color-ink)] font-mono"
              placeholder="24:D7:EB:0A:1B:2C"
              value={form.hardware_id}
              onChange={(event) => setForm({ ...form, hardware_id: event.target.value })}
            />
          </label>
          <label className="text-xs text-[var(--color-ink-soft)]">
            Nom (facultatif)
            <input
              className="input-field block px-3 py-2 text-sm text-[var(--color-ink)]"
              value={form.name}
              maxLength={80}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label className="text-xs text-[var(--color-ink-soft)]">
            Couveuse pilotée par le MASTER
            <select
              className="input-field block px-3 py-2 text-sm text-[var(--color-ink)]"
              value={form.incubator_id}
              onChange={(event) => setForm({ ...form, incubator_id: event.target.value })}
            >
              <option value="">— plus tard —</option>
              {incubators.filter((incubator) => !takenIncubators.has(incubator.id)).map((incubator) => (
                <option key={incubator.id} value={incubator.id}>{incubator.nom ?? incubator.name}</option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={busy} className="btn-primary flex items-center gap-2 py-2 px-4 text-sm disabled:opacity-50">
            <Plus className="w-4 h-4" /> Enregistrer
          </button>
        </form>
        <p className="mt-3 text-xs text-[var(--color-ink-soft)]">
          Les SLAVES apparaissent automatiquement dès que leur MASTER les relaie (même clé réseau <code>MESH_KEY_HEX</code>).
          Un module déjà enregistré dans un autre compte est refusé.
        </p>
      </Card>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-5 h-5 border-2 border-[var(--color-ink-faint)] border-t-[var(--color-ink)] rounded-full animate-spin" />
        </div>
      ) : masters.length === 0 ? (
        <Card><p className="text-sm text-[var(--color-ink-soft)]">Aucun équipement enregistré.</p></Card>
      ) : (
        masters.map((master) => (
          <Card key={master.id}>
            {row(master, true)}
            {slavesOf(master).map((slave) => row(slave, false))}
            {slavesOf(master).length === 0 && (
              <p className="pl-6 text-xs text-[var(--color-ink-soft)]">Aucun SLAVE relayé pour l’instant.</p>
            )}
          </Card>
        ))
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={executeConfirmed}
        title={confirm?.type === 'rotate' ? 'Générer une nouvelle clé ?' : 'Retirer ce module ?'}
        message={confirm?.type === 'rotate'
          ? 'L’ancienne clé est révoquée immédiatement : le MASTER ne pourra plus se synchroniser tant qu’il n’aura pas été reflashé avec la nouvelle.'
          : 'Le module et ses SLAVES ne seront plus acceptés par ce compte. Les couveuses continuent de fonctionner localement ; l’historique déjà reçu est conservé.'}
        confirmLabel={confirm?.type === 'rotate' ? 'Nouvelle clé' : 'Retirer'}
      />
    </div>
  );
}
