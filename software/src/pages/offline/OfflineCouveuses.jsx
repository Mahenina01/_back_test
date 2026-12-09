import React, { useState } from 'react';

import { Egg, Pencil, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { RoleBadge } from '../../components/online/IncubatorCard';
import {
  Button, Card, ConfirmDialog, ConnectionBadge, DataList, EmptyState, Field, Modal, notify, PageHeader,
} from '../../components/ui';
import {
  formatNumber, formatRelative, isNum, shortId,
} from '../../lib/format';
import { useLocal } from '../../services/local/LocalContext';

export default function OfflineCouveuses() {
  const { modules, rename, forget } = useLocal();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [forgetting, setForgetting] = useState(null);

  const save = async (event) => {
    event.preventDefault();
    try { await rename(editing.uid, name); notify.success('Nom enregistré sur cet appareil'); setEditing(null); } catch (error) { notify.error('Enregistrement impossible', error.message); }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Mes couveuses" description="Couveuses du MASTER sélectionné, désignées par leur CLOUD_INCUBATOR_ID. Le nom saisi ici est propre à cet appareil ; l’organisation MASTER/SLAVE se gère dans Équipements." />
      <Card padding="none">
        <DataList
          caption="Couveuses locales"
          rowKey={(row) => row.uid}
          onRowClick={(row) => navigate(`/offline/supervision?module=${row.uid}`)}
          mobileTitle={(row) => row.nom}
          columns={[
            { key: 'nom', header: 'Couveuse', render: (row) => <span className="font-medium text-ink">{row.nom}</span>, mobile: false },
            { key: 'role', header: 'Rôle', render: (row) => <RoleBadge role={row.device_role} /> },
            { key: 'uid', header: 'Identifiant', render: (row) => <span className="num" title={row.uid}>{shortId(row.uid)}</span> },
            { key: 'link', header: 'Liaison', render: (row) => <ConnectionBadge link={row.link} size="sm" /> },
            { key: 'temp', header: 'Température', render: (row) => <span className="num">{isNum(row.latest?.temperature) ? `${formatNumber(row.latest.temperature)} °C` : '—'}</span> },
            { key: 'seen', header: 'Dernière mesure', render: (row) => (row.latest?.recorded_at ? formatRelative(row.latest.recorded_at) : '—') },
            {
              key: 'actions', header: <span className="sr-only">Actions</span>, render: (row) => (
                <div className="flex justify-end gap-1" onClick={(event) => event.stopPropagation()} role="presentation">
                  <Button size="icon-sm" variant="ghost" aria-label={`Renommer ${row.nom}`} onClick={() => { setEditing(row); setName(row.nom); }}><Pencil className="h-4 w-4" /></Button>
                  <Button size="icon-sm" variant="danger-ghost" aria-label={`Oublier ${row.nom}`} onClick={() => setForgetting(row)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              ),
            },
          ]}
          rows={modules}
          empty={<EmptyState icon={Egg} title="Aucune couveuse connue" description="Elles apparaissent dès que l’application joint le MASTER." />}
        />
      </Card>

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Renommer la couveuse" description={editing ? `Identifiant ${editing.uid}` : ''}
        footer={<><Button onClick={() => setEditing(null)}>Annuler</Button><Button variant="primary" type="submit" form="rename-local">Enregistrer</Button></>}>
        <form id="rename-local" onSubmit={save}>
          <Field label="Nom"><input className="input-field" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} autoFocus /></Field>
        </form>
      </Modal>
      <ConfirmDialog open={Boolean(forgetting)} onClose={() => setForgetting(null)}
        onConfirm={async () => { const row = forgetting; setForgetting(null); await forget(row.uid); notify.success('Données locales supprimées'); }}
        title="Oublier cette couveuse ?" confirmLabel="Oublier"
        message="Son nom, ses mesures et ses alertes enregistrés sur cet appareil seront supprimés. La couveuse n’est pas modifiée et réapparaîtra si elle est toujours associée au MASTER." />
    </div>
  );
}
