import React, {
  useCallback, useEffect, useId, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';

import { Check, ChevronDown } from 'lucide-react';

import { cx } from '../../lib/format';

import { edgeIndex, matchTyped, stepIndex } from './listNavigation';
import useFloatingList, { floatingStyle } from './useFloatingList';

// Liste déroulante, à la place de <select> : même apparence partout, APK compris.
// options : [{ value, label, disabled? }] ; onChange reçoit la valeur choisie.
// Clavier : flèches, Début/Fin, Entrée/Espace, Échap, Tab, premières lettres.
export default function Select({
  value, onChange, options = [], placeholder = 'Choisir…', id, className, disabled = false, required,
  'aria-label': ariaLabel, 'aria-describedby': describedBy, 'aria-invalid': invalid,
}) {
  const autoId = useId();
  const listId = `${id || autoId}-liste`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const dismiss = useCallback(() => setOpen(false), []);
  const position = useFloatingList({
    open, anchorRef: buttonRef, listRef, onDismiss: dismiss,
  });

  const selectedIndex = options.findIndex((option) => String(option.value) === String(value ?? ''));
  const selected = options[selectedIndex];

  useEffect(() => {
    if (open && active >= 0) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, position]);

  const show = () => {
    if (disabled || !options.length) return;
    setActive(selectedIndex >= 0 ? selectedIndex : edgeIndex(options, 1));
    setOpen(true);
  };
  const hide = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const choose = (index) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (String(option.value) !== String(value ?? '')) onChange?.(option.value);
    hide();
  };

  const onKeyDown = (event) => {
    const { key } = event;
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault();
        show();
      }
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => stepIndex(options, index, key === 'ArrowDown' ? 1 : -1));
    } else if (key === 'Home' || key === 'End') {
      event.preventDefault();
      setActive(edgeIndex(options, key === 'Home' ? 1 : -1));
    } else if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      choose(active);
    } else if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();  // la fenêtre qui contient la liste reste ouverte
      hide();
    } else if (key === 'Tab') {
      setOpen(false);
    } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      const text = (now - typed.current.at < 700 ? typed.current.text : '') + key;
      typed.current = { text, at: now };
      const found = matchTyped(options, text.length > 1 ? active : active + 1, text);
      if (found >= 0) setActive(found);
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onKeyDown}
        className={cx('input-field flex items-center gap-2 text-left', className)}
      >
        <span className={cx('min-w-0 flex-1 truncate', !selected && 'text-ink-faint')}>{selected ? selected.label : placeholder}</span>
        <ChevronDown aria-hidden="true" className={cx('h-4 w-4 flex-shrink-0 text-ink-soft transition-transform duration-150', open && 'rotate-180')} />
      </button>
      {open && createPortal(
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          style={floatingStyle(position)}
          className="fixed z-[110] animate-fade-in overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-1 shadow-pop"
        >
          {options.map((option, index) => (
            <li
              key={String(option.value)}
              id={`${listId}-${index}`}
              role="option"
              data-index={index}
              aria-selected={index === selectedIndex}
              aria-disabled={option.disabled || undefined}
              onMouseEnter={() => { if (!option.disabled) setActive(index); }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
              className={cx(
                'flex cursor-pointer select-none items-start gap-2 rounded-control px-2.5 py-2 text-body',
                index === active && 'bg-surface-sunken',
                index === selectedIndex ? 'font-medium text-ink' : 'text-ink-soft',
                option.disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              <Check aria-hidden="true" className={cx('mt-0.5 h-4 w-4 flex-shrink-0 text-brand-ink', index !== selectedIndex && 'invisible')} />
              <span className="min-w-0 flex-1 break-words">{option.label}</span>
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </>
  );
}
