'use client';

import { useId, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { useLocale } from '../LocaleProvider';
import { Button, Input } from './controls';

/** A searchable, always-visible list inside the shared library filter panel. */
export function FilterOptions({
  label,
  options,
  selected,
  multiple,
  onChange,
  empty,
}: {
  label: string;
  options: string[];
  selected: string[];
  multiple?: boolean;
  onChange: (values: string[]) => void;
  empty: string;
}) {
  const { t, lowerText } = useLocale();
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(-1);
  const needle = lowerText(search.trim());
  const matches = options.filter((option) => lowerText(option).includes(needle));
  function choose(value: string) {
    onChange(
      selected.includes(value)
        ? selected.filter((item) => item !== value)
        : multiple
          ? [...selected, value]
          : [value],
    );
  }
  return (
    <div className="library-filter-options">
      <label htmlFor={id}>
        {label}
        {multiple && selected.length > 0 && ` (${selected.length})`}
      </label>
      <div className="resource-search">
        <Search size={15} />
        <Input
          id={id}
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={id + '-list'}
          aria-activedescendant={matches[active] ? id + '-' + active : undefined}
          placeholder={t('common.search')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setActive(-1);
            list.current?.scrollTo(0, 0);
          }}
          onBlur={() => setActive(-1)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !matches.length) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              choose(matches[active] ?? matches[0]);
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const next =
                e.key === 'ArrowDown'
                  ? (active + 1) % matches.length
                  : active <= 0
                    ? matches.length - 1
                    : active - 1;
              setActive(next);
              list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
            }
          }}
        />
      </div>
      <div ref={list} id={id + '-list'} role="listbox" aria-label={label} aria-multiselectable={!!multiple}>
        {matches.map((option, i) => (
          <Button
            role="option"
            key={option}
            id={id + '-' + i}
            tabIndex={-1}
            aria-selected={selected.includes(option)}
            data-active={active === i}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(option)}
          >
            {option}
            {selected.includes(option) && <Check size={15} />}
          </Button>
        ))}
      </div>
      {!matches.length && <small role="status">{empty}</small>}
    </div>
  );
}
