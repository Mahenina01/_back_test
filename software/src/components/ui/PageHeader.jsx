import React from 'react';

// En-tête de page : titre explicite, description courte, actions principales.
export default function PageHeader({ title, description, meta, actions, children }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-heading text-ink">{title}</h1>
        {meta}
        {description && <p className="mt-1 max-w-2xl text-body text-ink-soft">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">{actions}</div>}
    </div>
  );
}
