import React, { cloneElement, isValidElement, useId } from 'react';

// Champ de formulaire : libellé, aide et erreur reliés au contrôle (accessibilité).
export default function Field({ label, hint, error, children, className, required }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const control = isValidElement(children)
    ? cloneElement(children, {
      id: children.props.id || id,
      'aria-describedby': [hintId, errorId].filter(Boolean).join(' ') || undefined,
      'aria-invalid': error ? 'true' : undefined,
      required: children.props.required ?? required,
    })
    : children;
  return (
    <div className={className}>
      {label && (
        <label htmlFor={children?.props?.id || id} className="mb-1.5 block text-body font-medium text-ink">
          {label}{required && <span className="text-crit" aria-hidden="true"> *</span>}
        </label>
      )}
      {control}
      {hint && !error && <p id={hintId} className="mt-1.5 text-caption text-ink-soft">{hint}</p>}
      {error && <p id={errorId} className="mt-1.5 text-caption font-medium text-crit">{error}</p>}
    </div>
  );
}
