import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons';

export interface ComboOption {
  value: string;
  label: string;
  /** A line under the label, e.g. the goal an initiative is in. */
  hint?: string;
}

/**
 * A search box that suggests matches as you type: pick one with the mouse or the arrow keys and Enter. Typing after a
 * pick clears it, so what's shown is always either a real choice or a search.
 */
export function Combobox({ id, options, value, onChange, placeholder, empty = 'Nothing matches.', clearable = false, className = '', label }: {
  id?: string;
  options: ComboOption[];
  /** The chosen option's value, or '' for none. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Shown when nothing matches what's typed. */
  empty?: string;
  /** Shows an × to clear the choice. */
  clearable?: boolean;
  className?: string;
  /** An accessible name when there's no visible <label for>. */
  label?: string;
}) {
  const chosen = options.find((o) => o.value === value);
  const [query, setQuery] = useState(chosen?.label ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);

  // A choice made elsewhere (or cleared) shows in the box.
  useEffect(() => { setQuery(chosen?.label ?? ''); }, [chosen?.label]);

  const q = query.trim().toLowerCase();
  const searching = !chosen || chosen.label !== query;
  const matches = (searching && q ? options.filter((o) => o.label.toLowerCase().includes(q) || o.hint?.toLowerCase().includes(q)) : options).slice(0, 50);

  const pick = (o: ComboOption) => { onChange(o.value); setQuery(o.label); setOpen(false); };

  return (
    <div className={`combo ${className}`}>
      <Icon name="search" size={14} />
      <input
        ref={input} id={id} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" autoComplete="off"
        aria-label={label} aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        placeholder={placeholder} value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); if (value) onChange(''); }}
        onFocus={(e) => { setOpen(true); e.currentTarget.select(); }}
        onBlur={() => { setOpen(false); if (!chosen) setQuery(''); else setQuery(chosen.label); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && open && matches[active]) { e.preventDefault(); pick(matches[active]!); }
          else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
        }}
      />
      {clearable && value && (
        <button type="button" className="icon-btn small combo-clear" aria-label="Clear" onClick={() => { onChange(''); setQuery(''); input.current?.focus(); }}>
          <Icon name="close" size={11} />
        </button>
      )}
      {open && (
        <ul className="combo-list" role="listbox" id={listId}>
          {matches.map((o, i) => (
            <li key={o.value} id={`${listId}-${i}`} role="option" aria-selected={o.value === value} className={i === active ? 'active' : ''}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setActive(i)}>
              <span>{o.label}</span>
              {o.hint && <small>{o.hint}</small>}
            </li>
          ))}
          {matches.length === 0 && <li className="combo-empty">{empty}</li>}
        </ul>
      )}
    </div>
  );
}
