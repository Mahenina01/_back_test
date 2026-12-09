import React from 'react';

import { Select } from '../../components/ui';

export default function ModulePicker({ modules, value, onChange }) {
  if (modules.length < 2) return null;
  return (
    <label className="flex min-w-0 items-center gap-2 text-caption text-ink-soft">
      <span className="flex-shrink-0">Couveuse</span>
      <Select
        className="h-10 min-w-0 py-0"
        aria-label="Couveuse"
        value={value ?? ''}
        onChange={onChange}
        options={modules.map((module) => ({
          value: module.uid,
          label: `${module.nom} · ${module.device_role === 'master' ? 'MASTER' : 'SLAVE'}`,
        }))}
      />
    </label>
  );
}
