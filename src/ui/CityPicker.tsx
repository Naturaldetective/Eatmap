import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { CityRecord } from '../db/schema';
import Icon from './Icon';
import { filterCities } from './citySearch';

const MAX_VISIBLE = 60;

interface Props {
  cities: CityRecord[];
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
}

export default function CityPicker({ cities, value, onChange, disabled = false }: Props) {
  const uid = useId();
  const inputId = `${uid}-input`;
  const listId = `${uid}-listbox`;
  const optionId = (i: number) => `${uid}-opt-${i}`;

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => cities.find((c) => c.code === value), [cities, value]);
  const hasTyped = query.trim().length > 0;
  // 选中后未改动输入框时，展开显示全部城市（当前城市置顶），方便直接换一个
  const showingSelected = !!selected && query.trim() === selected.name;

  const results = useMemo(() => {
    if (showingSelected && selected) {
      return [selected, ...cities.filter((c) => c.code !== selected.code)];
    }
    return filterCities(cities, query);
  }, [cities, query, selected, showingSelected]);

  const visible = results.slice(0, MAX_VISIBLE);

  useEffect(() => {
    setActive(open && visible.length ? 0 : -1);
  }, [open, query, cities, value, visible.length]);

  useEffect(() => {
    if (!open || active < 0) return;
    const el = listRef.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  function commit(city: CityRecord) {
    onChange(city.code);
    setQuery(city.name);
    setOpen(false);
    setActive(-1);
    if (document.activeElement === inputRef.current) {
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }

  function clear() {
    onChange('');
    setQuery('');
    setActive(-1);
    setOpen(true);
    inputRef.current?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (!visible.length) return;
      setActive((i) => (i < 0 ? 0 : (i + 1) % visible.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (!visible.length) return;
      setActive((i) => (i < 0 ? visible.length - 1 : (i - 1 + visible.length) % visible.length));
      return;
    }
    if (e.key === 'Enter') {
      if (!open || !visible.length) return;
      e.preventDefault();
      const pick = visible[active >= 0 ? active : 0];
      if (pick) commit(pick);
      return;
    }
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery(selected?.name ?? '');
        setActive(-1);
      } else if (query) {
        e.preventDefault();
        onChange('');
        setQuery('');
      }
      return;
    }
    if (e.key === 'Tab') setOpen(false);
  }

  function onBlur() {
    setOpen(false);
    if (value) {
      if (selected) setQuery(selected.name);
      return;
    }
    const q = query.trim();
    if (!q) return;
    const matches = filterCities(cities, q);
    if (matches.length === 1) commit(matches[0]);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2"
      >
        <Icon name="pin" className="h-3.5 w-3.5" />
        城市
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
          aria-required="true"
          aria-invalid={!value && hasTyped}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={query}
          placeholder={cities.length ? '输入城市名、省份或别名，如「成都」' : '正在加载城市词典…'}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            if (value) onChange('');
            setOpen(true);
          }}
          onFocus={(e) => {
            setOpen(true);
            e.currentTarget.select();
          }}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          className="kd-input w-full pr-8 text-[13px] disabled:opacity-60"
        />
        {(query || value) && !disabled && (
          <button
            type="button"
            aria-label="清空城市"
            title="清空"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        )}

        {open && (
          <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_rgba(38,33,29,0.14)]">
            {visible.length > 0 ? (
              <ul ref={listRef} id={listId} role="listbox" className="max-h-60 overflow-y-auto py-1">
                {visible.map((city, i) => {
                  const isSelected = city.code === value;
                  const isActive = i === active;
                  return (
                    <li
                      key={city.code}
                      id={optionId(i)}
                      role="option"
                      aria-selected={isSelected}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => commit(city)}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-[13px] transition-colors ${
                        isActive ? 'bg-surface-2 text-ink' : 'text-ink-2'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-food">
                          {isSelected && <Icon name="check" className="h-3.5 w-3.5" />}
                        </span>
                        <span className={`truncate ${isSelected ? 'font-semibold text-ink' : ''}`}>
                          {city.name}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11.5px] text-ink-3">{city.province}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-3 py-3 text-[12.5px] text-ink-3">
                {cities.length ? '没有匹配的城市，换个关键字试试' : '城市词典加载中…'}
              </p>
            )}
            {results.length > visible.length && (
              <p className="border-t border-line bg-surface-2/50 px-3 py-2 text-[11.5px] text-ink-3">
                共 {results.length} 个匹配，继续输入可缩小范围
              </p>
            )}
          </div>
        )}
      </div>
      {!value && hasTyped && !open && (
        <p className="text-[11.5px] text-danger">请从列表中选择一个城市</p>
      )}
    </div>
  );
}
