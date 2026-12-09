import React, { forwardRef } from 'react';

import { Loader2 } from 'lucide-react';

import { cx } from '../../lib/format';

const VARIANTS = {
  primary: 'bg-primary text-ink-inverse hover:bg-primary-hover shadow-card ring-1 ring-inset ring-brand/70',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-surface-muted',
  ghost: 'text-ink-soft hover:bg-surface-muted hover:text-ink',
  danger: 'bg-crit text-ink-inverse hover:brightness-95',
  'danger-ghost': 'text-crit hover:bg-crit-soft',
  brand: 'bg-brand text-brand-ink hover:bg-brand-light',
};

const SIZES = {
  sm: 'h-8 px-3 text-caption gap-1.5',
  md: 'h-10 px-4 text-body gap-2',
  lg: 'h-11 px-5 text-lead gap-2',
  icon: 'h-10 w-10 justify-center',
  'icon-sm': 'h-8 w-8 justify-center',
};

// Bouton unique de l'application. `loading` désactive le bouton et l'annonce.
const Button = forwardRef(function Button(
  { as: Component = 'button', variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight,
    loading = false, disabled, className, children, type, ...props },
  ref,
) {
  const isButton = Component === 'button';
  return (
    <Component
      ref={ref}
      type={isButton ? type || 'button' : undefined}
      disabled={isButton ? disabled || loading : undefined}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex items-center justify-center whitespace-nowrap rounded-control font-medium transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant] || VARIANTS.secondary,
        SIZES[size] || SIZES.md,
        className,
      )}
      {...props}
    >
      {loading
        ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        : Icon && <Icon className="h-4 w-4 flex-shrink-0" strokeWidth={1.9} aria-hidden="true" />}
      {children}
      {IconRight && !loading && <IconRight className="h-4 w-4 flex-shrink-0" strokeWidth={1.9} aria-hidden="true" />}
    </Component>
  );
});

export default Button;
