import React, {
  useCallback, useEffect, useId, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';

import { cx } from '../../lib/format';

import { filterSuggestions } from './listNavigation';
import useFloatingList, { floatingStyle } from './useFloatingList';

// Champ libre avec liste de suggestions, à la place de <input list> + <datalist> :
// on choisit une suggestion ou on tape autre chose (ex. réseau Wi-Fi masqué).
// suggestions : [{ value, hint? }] ; onChange reçoit le texte.
export default function Combobox({
  value, onChange, suggestions = [], id, className, placeholder, disabled = false, required,
  autoComplete = 'off', spellCheck, 'aria-describedby': describedBy, 'aria-invalid': invalid,
}) {
  const autoId = useId();
  const listId = `${id || autoId}-suggestions`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const dismiss = useCallback(() => setOpen(false), []);
  const shown = filterSuggestions(suggestions, value);
  const visible = open && !disabled && shown.length > 0;
  const position = useFloatingList({
    open: visible, anchorRef: inputRef, listRef, onDismiss: dismiss,
  });

  useEffect(() => { setActive(-1); }, [value]);
  useEffect(() => {
    if (visible && active >= 0) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [visible, active, position]);

  const choose = (item) => {
    onChange?.(item.value);
    setOpen(false);
  };

  const onKeyDown = (event) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (!shown.length) return;
      event.preventDefault();
      if (!visible) {
        setOpen(true);
        setActive(key === 'ArrowDown' ? 0 : shown.length - 1);
        return;
      }
      setActive((index) => (key === 'ArrowDown' ? Math.min(index + 1, shown.length - 1) : Math.max(index - 1, 0)));
    } else if (key === 'Enter' && visible && active >= 0) {
      event.preventDefault();  // choisit la suggestion sans envoyer le formulaire
      choose(shown[active]);
    } else if (key === 'Escape' && visible) {
      event.preventDefault();
      event.stopPropagation();  // la fenêtre qui contient le champ reste ouverte
      setOpen(false);
    } else if (key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls={visible ? listId : undefined}
        aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        required={required}
        disabled={disabled}
        autoComplete={autoComplete}
        spellCheck={spellCheck}
        placeholder={placeholder}
        value={value}
        onChange={(event) => { onChange?.(event.target.value); setOpen(true); }}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className={cx('input-field', className)}
      />
      {visible && createPortal(
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          style={floatingStyle(position)}
          className="fixed z-[110] animate-fade-in overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-1 shadow-pop"
        >
          {shown.map((item, index) => (
            <li
              key={item.value}
              id={`${listId}-${index}`}
              role="option"
              data-index={index}
              aria-selected={index === active}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(item)}
              className={cx(
                'flex cursor-pointer select-none items-baseline justify-between gap-3 rounded-control px-2.5 py-2 text-body text-ink',
                index === active && 'bg-surface-sunken',
                item.value === value && 'font-medium',
              )}
            >
              <span className="min-w-0 truncate">{item.value}</span>
              {item.hint && <span className="flex-shrink-0 text-caption text-ink-faint">{item.hint}</span>}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </>
  );
}
