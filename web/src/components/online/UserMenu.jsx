import React from 'react';

import { LogOut, MonitorSmartphone, UserRound } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { useAuth } from '../../hooks/useAuth';
import { cx } from '../../lib/format';
import { platform } from '../../platform';
import Popover from '../ui/Popover';

export function Avatar({ name, className }) {
  const initials = (name || 'U').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  return (
    <span className={cx('flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-brand-soft text-caption font-semibold text-brand-ink', className)} aria-hidden="true">
      {initials}
    </span>
  );
}

export default function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <Popover
      label="Compte"
      width="w-64"
      trigger={({ toggle, props }) => (
        <button type="button" onClick={toggle} {...props} className="flex items-center gap-2 rounded-full p-0.5 hover:bg-surface-muted sm:rounded-control sm:py-1 sm:pl-1 sm:pr-2">
          <Avatar name={user?.name} />
          <span className="hidden max-w-[9rem] truncate text-body font-semibold text-ink md:block">{user?.name}</span>
        </button>
      )}
    >
      {({ close }) => (
        <div className="py-1.5">
          <div className="border-b border-line px-4 pb-3 pt-2">
            <p className="truncate text-body font-semibold text-ink">{user?.name}</p>
            <p className="truncate text-caption text-ink-soft">{user?.email}</p>
          </div>
          <div className="p-1.5">
            <Link to="/profil" onClick={close} className="flex items-center gap-2.5 rounded-control px-2.5 py-2 text-body text-ink hover:bg-surface-muted">
              <UserRound className="h-4 w-4 text-ink-soft" /> Mon profil
            </Link>
            {platform.isShell && (
              <button type="button" onClick={() => { close(); platform.openModeSelection(); }} className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-body text-ink hover:bg-surface-muted">
                <MonitorSmartphone className="h-4 w-4 text-ink-soft" /> Changer de plateforme
              </button>
            )}
            <button
              type="button"
              onClick={() => { close(); logout(); navigate('/login'); }}
              className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-body text-crit hover:bg-crit-soft"
            >
              <LogOut className="h-4 w-4" /> Se déconnecter
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}
