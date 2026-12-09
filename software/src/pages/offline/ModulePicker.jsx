import React from 'react';

export default function ModulePicker({ modules, value, onChange }) {
  if (modules.length < 2) return null;
  return (
    <label className="flex min-w-0 items-center gap-2 text-caption text-ink-soft">
      <span className="flex-shrink-0">Couveuse</span>
      <select className="input-field h-10 min-w-0 py-0" value={value ?? ''} onChange={(event) => onChange(event.target.value)}>
        {modules.map((module) => (
          <option key={module.uid} value={module.uid}>
            {module.nom} · {module.device_role === 'master' ? 'MASTER' : 'SLAVE'}
          </option>
        ))}
      </select>
    </label>
  );
}
