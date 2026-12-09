import React from 'react';

import { LogOut, MonitorSmartphone, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Avatar } from '../../components/online/UserMenu';
import { Badge, Button, Card, PageHeader } from '../../components/ui';
import { useIncubator } from '../../context/IncubatorContext';
import { useAuth } from '../../hooks/useAuth';
import { platform } from '../../platform';

function Row({ label, children }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="text-body text-ink-soft">{label}</dt>
      <dd className="min-w-0 break-words text-body text-ink">{children}</dd>
    </div>
  );
}

export default function Profil() {
  const { user, logout } = useAuth();
  const { incubators } = useIncubator();
  const navigate = useNavigate();
  return (
    <div className="space-y-6">
      <PageHeader title="Mon profil" description="Informations de votre compte et de votre session." />
      <Card>
        <div className="flex items-center gap-4">
          <Avatar name={user?.name} className="h-14 w-14 text-lead" />
          <div className="min-w-0">
            <p className="truncate text-title text-ink">{user?.name}</p>
            <p className="truncate text-body text-ink-soft">{user?.email}</p>
          </div>
        </div>
        <dl className="mt-4 divide-y divide-line border-t border-line">
          <Row label="Rôle">{user?.role === 'admin' ? 'Administrateur' : 'Utilisateur'}</Row>
          <Row label="Couveuses">{incubators.length}</Row>
          <Row label="Isolation des données">
            <span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-ok" /> Vos couveuses, mesures et modules ne sont visibles que par ce compte.</span>
          </Row>
          <Row label="Plateforme"><Badge tone="info">ONLINE · Cloud</Badge></Row>
        </dl>
      </Card>
      <Card title="Session">
        <div className="flex flex-col gap-2 sm:flex-row">
          {platform.isShell && <Button icon={MonitorSmartphone} onClick={() => platform.openModeSelection()}>Changer de plateforme</Button>}
          <Button variant="danger-ghost" icon={LogOut} onClick={() => { logout(); navigate('/login'); }}>Se déconnecter de cet appareil</Button>
        </div>
      </Card>
    </div>
  );
}
