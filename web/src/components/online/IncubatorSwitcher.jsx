import React from 'react';

import { Check, ChevronDown, Egg, Settings2 } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useIncubator } from '../../context/IncubatorContext';
import { cx, displayNumber } from '../../lib/format';
import ConnectionBadge from '../ui/ConnectionBadge';
import Popover from '../ui/Popover';

// Sélecteur de la couveuse courante (contexte des pages de supervision).
export default function IncubatorSwitcher() {
  const { incubators, selectedIncubator, selectIncubator, loading } = useIncubator();
  if (loading && !incubators.length) return <span className="text-caption text-ink-soft">Chargement des couveuses…</span>;
  if (!incubators.length) {
    return (
      <Link to="/couveuses" className="text-caption font-medium text-brand-ink underline-offset-2 hover:underline">
        Ajouter une première couveuse
      </Link>
    );
  }
  return (
    <Popover
      align="left"
      width="w-[22rem]"
      label="Choisir la couveuse"
      trigger={({ toggle, props }) => (
        <button type="button" onClick={toggle} {...props} className="-ml-1.5 flex max-w-full items-center gap-2 rounded-control px-1.5 py-0.5 text-left hover:bg-surface-muted">
          <span className="truncate text-body font-semibold text-ink sm:text-lead">{selectedIncubator?.nom ?? 'Choisir une couveuse'}</span>
          {selectedIncubator && <ConnectionBadge link={selectedIncubator.link} size="sm" />}
          <ChevronDown className="h-4 w-4 flex-shrink-0 text-ink-soft" />
        </button>
      )}
    >
      {({ close }) => (
        <div className="py-1.5">
          <p className="px-3 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Mes couveuses</p>
          <ul className="max-h-80 overflow-y-auto">
            {incubators.map((incubator) => {
              const selected = incubator.id === selectedIncubator?.id;
              return (
                <li key={incubator.id}>
                  <button
                    type="button"
                    onClick={() => { selectIncubator(incubator.id); close(); }}
                    className={cx('flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-muted', selected && 'bg-surface-muted')}
                  >
                    <Egg className="h-4 w-4 flex-shrink-0 text-ink-soft" strokeWidth={1.8} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-medium text-ink">{incubator.nom}</span>
                      <span className="block truncate text-caption text-ink-soft">
                        {incubator.device_role ? `${incubator.device_role === 'master' ? 'MASTER' : 'SLAVE'} · n° ${displayNumber(incubator.hardware_id, incubator.id)}` : 'Aucune couveuse reliée'}
                      </span>
                    </span>
                    <ConnectionBadge link={incubator.link} size="sm" />
                    {selected && <Check className="h-4 w-4 text-ok" aria-label="sélectionnée" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-1 border-t border-line px-1.5 pt-1.5">
            <Link to="/couveuses" onClick={close} className="flex items-center gap-2 rounded-control px-2 py-2 text-body text-ink-soft hover:bg-surface-muted hover:text-ink">
              <Settings2 className="h-4 w-4" /> Gérer mes couveuses
            </Link>
          </div>
        </div>
      )}
    </Popover>
  );
}
