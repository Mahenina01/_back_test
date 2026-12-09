import React from 'react';

import { cx } from '../../lib/format';

// Carte standard : en-tête optionnel (titre, description, actions) + contenu.
export default function Card({
  title, description, icon: Icon, actions, footer, children, className, bodyClassName,
  padding = 'md', as: Component = 'section', onClick, ...props
}) {
  const pad = padding === 'none' ? '' : padding === 'sm' ? 'p-4' : 'p-4 sm:p-5';
  const hasHeader = title || actions;
  return (
    <Component
      className={cx(
        // min-w-0 : dans une grille, un texte long (numéro, nom de Wi-Fi) ne doit
        // jamais élargir la carte au-delà de l'écran (téléphone).
        'min-w-0 rounded-card border border-line bg-surface shadow-card',
        onClick && 'cursor-pointer transition-colors hover:border-line-strong',
        className,
      )}
      onClick={onClick}
      {...props}
    >
      {hasHeader && (
        <header className={cx('flex flex-wrap items-start justify-between gap-3', padding === 'none' ? 'p-4 sm:p-5 pb-0 sm:pb-0' : cx(pad, 'pb-0 sm:pb-0'))}>
          <div className="flex min-w-0 items-start gap-2.5">
            {Icon && (
              <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-control bg-surface-muted text-ink-soft">
                <Icon className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              {title && <h2 className="text-title text-ink">{title}</h2>}
              {description && <p className="mt-0.5 text-body text-ink-soft">{description}</p>}
            </div>
          </div>
          {actions && <div className="flex flex-shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx(pad, hasHeader && padding !== 'none' && 'pt-4 sm:pt-4', bodyClassName)}>{children}</div>
      {footer && <footer className="border-t border-line px-4 py-3 sm:px-5">{footer}</footer>}
    </Component>
  );
}
