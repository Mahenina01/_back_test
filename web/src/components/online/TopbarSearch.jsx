import React, { useEffect, useMemo, useRef, useState } from 'react';

import { Egg, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { useIncubator } from '../../context/IncubatorContext';
import { cx, displayNumber } from '../../lib/format';

// Sans accents ni majuscules : « equipements » trouve « Équipements ».
const fold = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Recherche de la barre du haut : pages du menu et couveuses du compte.
export default function TopbarSearch({ navGroups }) {
  const { incubators, selectIncubator } = useIncubator();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);

  const results = useMemo(() => {
    const needle = fold(query.trim());
    if (!needle) return [];
    const couveuses = incubators
      .filter((incubator) => fold(`${incubator.nom} ${displayNumber(incubator.hardware_id, incubator.id)}`).includes(needle))
      .slice(0, 5)
      .map((incubator) => ({
        key: `c-${incubator.id}`,
        icon: Egg,
        label: incubator.nom,
        hint: `N° ${displayNumber(incubator.hardware_id, incubator.id)}`,
        go: () => { selectIncubator(incubator.id); navigate('/supervision'); },
      }));
    const pages = navGroups
      .flatMap((group) => group.items)
      .filter((item) => fold(item.label).includes(needle))
      .slice(0, 5)
      .map((item) => ({ key: `p-${item.path}`, icon: item.icon, label: item.label, hint: 'Page', go: () => navigate(item.path) }));
    return [...couveuses, ...pages];
  }, [query, incubators, navGroups, navigate, selectIncubator]);

  useEffect(() => { setCursor(0); }, [query]);

  useEffect(() => {
    const onPointer = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    // Ctrl+K (ou ⌘K) place le curseur dans la recherche.
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const choose = (result) => {
    result.go();
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown' && results.length) {
      event.preventDefault();
      setCursor((value) => (value + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length) {
      event.preventDefault();
      setCursor((value) => (value - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && results[cursor]) {
      event.preventDefault();
      choose(results[cursor]);
    } else if (event.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  const showList = open && query.trim().length > 0;

  return (
    <div ref={rootRef} className="relative hidden md:block">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" strokeWidth={1.8} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Rechercher"
        aria-label="Rechercher une couveuse ou une page"
        role="combobox"
        aria-expanded={showList}
        aria-controls="recherche-resultats"
        aria-activedescendant={showList && results[cursor] ? `recherche-${results[cursor].key}` : undefined}
        autoComplete="off"
        className="h-9 w-40 rounded-control border border-line-strong bg-surface pl-8 pr-3 text-body text-ink placeholder:text-ink-faint transition-[width,border-color] focus:w-64 focus:border-brand-strong focus:outline-none focus:ring-4 focus:ring-brand/25 lg:w-48"
      />
      {showList && (
        <ul
          id="recherche-resultats"
          role="listbox"
          className="absolute right-0 top-full z-50 mt-2 w-72 animate-fade-in overflow-hidden rounded-card border border-line bg-surface py-1 shadow-pop"
        >
          {results.length === 0 ? (
            <li className="px-3 py-3 text-body text-ink-soft">Aucun résultat pour « {query.trim()} ».</li>
          ) : results.map((result, index) => (
            <li
              key={result.key}
              id={`recherche-${result.key}`}
              role="option"
              aria-selected={index === cursor}
              onMouseEnter={() => setCursor(index)}
              onMouseDown={(event) => { event.preventDefault(); choose(result); }}
              className={cx('flex cursor-pointer items-center gap-2.5 px-3 py-2 text-body', index === cursor ? 'bg-surface-muted' : '')}
            >
              <result.icon className="h-4 w-4 flex-shrink-0 text-ink-soft" strokeWidth={1.8} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-ink">{result.label}</span>
              <span className="flex-shrink-0 text-caption text-ink-faint">{result.hint}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
