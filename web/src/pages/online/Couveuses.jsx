import React, { useEffect, useState } from 'react';

import { Activity, Egg, MoreHorizontal, Pencil, Plus, Router, Trash2 } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Button, Card, ConfirmDialog, ConnectionBadge, DataList, EmptyState, Field, Modal, notify, PageHeader, Popover, Spinner,
} from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import {
  formatMac, formatNumber, formatRelative, isNum,
} from '../../lib/format';
import { apiClient } from '../../services/cloud/apiClient';

function NameModal({ open, initial = '', title, confirmLabel, onClose, onSubmit }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setName(initial); setError(''); } }, [open, initial]);
  const submit = async (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 80) { setError('Entre 2 et 80 caractères.'); return; }
    setSaving(true);
    try { await onSubmit(trimmed); onClose(); } catch (err) { setError(err.message || 'Enregistrement impossible.'); } finally { setSaving(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button onClick={onClose} disabled={saving}>Annuler</Button><Button variant="primary" type="submit" form="incubator-name" loading={saving}>{confirmLabel}</Button></>}>
      <form id="incubator-name" onSubmit={submit}>
        <Field label="Nom de la couveuse" hint="Par exemple : Couveuse atelier, Couveuse 2…" error={error} required>
          <input className="input-field" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoComplete="off" />
        </Field>
      </form>
    </Modal>
  );
}

export default function Couveuses() {
  const { incubators, loading, loadIncubators, selectIncubator } = useIncubator();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(searchParams.get('ajout') === '1');
  const [renaming, setRenaming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const closeAdd = () => { setAdding(false); if (searchParams.get('ajout')) setSearchParams({}, { replace: true }); };
  const open = (incubator) => { selectIncubator(incubator.id); navigate('/supervision'); };

  const create = async (name) => {
    const created = await apiClient.postIncubator({ nom: name });
    await loadIncubators(created.id);
    notify.success('Couveuse créée', 'Associez-lui un module depuis Équipements.');
  };
  const rename = async (name) => {
    await apiClient.putIncubator(renaming.id, { name });
    await loadIncubators(renaming.id);
    notify.success('Couveuse renommée');
  };
  const remove = async () => {
    setDeleteBusy(true);
    try {
      await apiClient.deleteIncubator(deleting.id);
      await loadIncubators();
      notify.success('Couveuse supprimée');
      setDeleting(null);
    } catch (err) {
      notify.error('Suppression impossible', err.message);
    } finally {
      setDeleteBusy(false);
    }
  };

  const columns = [
    { key: 'name', header: 'Couveuse', mobile: false, render: (row) => (
      <div className="min-w-0">
        <p className="truncate font-medium text-ink">{row.nom}</p>
        <p className="truncate text-caption text-ink-soft">{row.cycle ? `${row.cycle.species ?? 'Incubation'} · jour ${row.cycle.current_day}` : 'Aucune incubation'}</p>
      </div>
    ) },
    { key: 'link', header: 'État', render: (row) => <ConnectionBadge link={row.link} size="sm" /> },
    { key: 'module', header: 'Module', render: (row) => (row.hardware_id ? (
      <span className="inline-flex items-center gap-2"><RoleBadge role={row.device_role} /><span className="num text-caption text-ink-soft">{formatMac(row.hardware_id)}</span></span>
    ) : <Link to="/equipements" onClick={(event) => event.stopPropagation()} className="text-caption font-medium text-brand-ink hover:underline">Associer un module</Link>) },
    { key: 'temp', header: 'Température', className: 'text-right', render: (row) => <span className="num">{isNum(row.latest?.temperature) ? `${formatNumber(row.latest.temperature)} °C` : '—'}</span> },
    { key: 'hum', header: 'Humidité', className: 'text-right', render: (row) => <span className="num">{isNum(row.latest?.humidity) ? `${formatNumber(row.latest.humidity, 0)} %` : '—'}</span> },
    { key: 'seen', header: 'Dernière mesure', render: (row) => <span className="text-ink-soft">{row.latest?.recorded_at ? formatRelative(row.latest.recorded_at) : 'Jamais'}</span> },
    { key: 'actions', header: <span className="sr-only">Actions</span>, className: 'w-12 text-right', mobile: false, render: (row) => (
      <div onClick={(event) => event.stopPropagation()} className="flex justify-end">
        <Popover width="w-52" label={`Actions pour ${row.nom}`} trigger={({ toggle, props }) => (
          <Button variant="ghost" size="icon-sm" onClick={toggle} {...props}><MoreHorizontal className="h-4 w-4" /></Button>
        )}>
          {({ close }) => (
            <div className="p-1.5">
              <button type="button" className="flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-body hover:bg-surface-muted" onClick={() => { close(); open(row); }}><Activity className="h-4 w-4 text-ink-soft" /> Superviser</button>
              <button type="button" className="flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-body hover:bg-surface-muted" onClick={() => { close(); setRenaming(row); }}><Pencil className="h-4 w-4 text-ink-soft" /> Renommer</button>
              <button type="button" className="flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-body text-crit hover:bg-crit-soft" onClick={() => { close(); setDeleting(row); }}><Trash2 className="h-4 w-4" /> Supprimer</button>
            </div>
          )}
        </Popover>
      </div>
    ) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mes couveuses"
        description="Chaque couveuse est reliée à un module (MASTER ou SLAVE). Sans module, elle n'affiche aucune mesure."
        actions={(
          <>
            <Button as={Link} to="/equipements" icon={Router}>Équipements</Button>
            <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Ajouter une couveuse</Button>
          </>
        )}
      />
      <Card padding="none">
        {loading && !incubators.length ? <Spinner /> : (
          <DataList
            caption="Liste des couveuses"
            columns={columns}
            rows={incubators}
            onRowClick={open}
            mobileTitle={(row) => (
              <div className="flex items-center justify-between gap-3">
                <p className="truncate font-medium text-ink">{row.nom}</p>
                <div className="flex gap-1" onClick={(event) => event.stopPropagation()}>
                  <Button variant="ghost" size="icon-sm" aria-label={`Renommer ${row.nom}`} onClick={() => setRenaming(row)}><Pencil className="h-4 w-4" /></Button>
                  <Button variant="danger-ghost" size="icon-sm" aria-label={`Supprimer ${row.nom}`} onClick={() => setDeleting(row)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
            )}
            empty={<EmptyState icon={Egg} title="Aucune couveuse" description="Ajoutez votre première couveuse pour commencer la supervision." action={<Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Ajouter une couveuse</Button>} />}
          />
        )}
      </Card>

      <NameModal open={adding} title="Nouvelle couveuse" confirmLabel="Créer" onClose={closeAdd} onSubmit={create} />
      <NameModal open={Boolean(renaming)} initial={renaming?.nom} title="Renommer la couveuse" confirmLabel="Enregistrer" onClose={() => setRenaming(null)} onSubmit={rename} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={deleteBusy}
        title={`Supprimer « ${deleting?.nom ?? ''} » ?`}
        message="Son historique de mesures, ses alertes et ses incubations seront définitivement supprimés de la plateforme. Le module associé redevient disponible ; la couveuse physique continue de fonctionner."
        confirmLabel="Supprimer définitivement"
      />
    </div>
  );
}
