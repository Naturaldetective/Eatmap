import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { DistrictRecord } from '../db/districts';
import Icon from './Icon';

interface Props {
  districts: DistrictRecord[];
  value: string;
  onChange: (code: string) => void;
  citySelected: boolean;
  loading?: boolean;
  disabled?: boolean;
}

function filterDistricts(districts: DistrictRecord[], rawQuery: string): DistrictRecord[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return districts;
  return districts.filter((d) => d.name.toLowerCase().includes(q));
}

export default function DistrictPicker({
  districts,
  value,
  onChange,
  citySelected,
  loading = false,
  disabled = false,
}: Props) {
  const uid = useId();
  const inputId = `${uid}-input`;
  const listId = `${uid}-listbox`;
  const optionId = (i: number) => `${uid}-opt-${i}`;

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => districts.find((d) => d.code === value), [districts, value]);
  const hasTyped = query.trim().length > 0;
  const showingSelected = !!selected && query.trim() === selected.name;

  useEffect(() => {
    if (selected) setQuery(selected.name);
  }, [selected]);

  const results = useMemo(() => {
    if (showingSelected && selected) {
      return [selected, ...districts.filter((d) => d.code !== selected.code)];
    }
    return filterDistricts(districts, query);
  }, [districts, query, selected, showingSelected]);

  const inputDisabled = disabled || !citySelected || loading || districts.length === 0;

  useEffect(() => {
    setActive(open && results.length ? 0 : -1);
  }, [open, query, districts, value, results.length]);

  useEffect(() => {
    if (!open || active < 0) return;
    const el = listRef.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  function commit(district: DistrictRecord) {
    onChange(district.code);
    setQuery(district.name);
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
      if (!results.length) return;
      setActive((i) => (i < 0 ? 0 : (i + 1) % results.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (!results.length) return;
      setActive((i) => (i < 0 ? results.length - 1 : (i - 1 + results.length) % results.length));
      return;
    }
    if (e.key === 'Enter') {
      if (!open || !results.length) return;
      e.preventDefault();
      const pick = results[active >= 0 ? active : 0];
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
    const matches = filterDistricts(districts, q);
    if (matches.length === 1) commit(matches[0]);
  }

  const placeholder = !citySelected
    ? '请先选择城市'
    : loading
      ? '正在加载区县…'
      : districts.length === 0
        ? '暂无区县数据'
        : '输入区县名，如「武侯」';

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2"
      >
        <Icon name="pin" className="h-3.5 w-3.5" />
        区县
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
          disabled={inputDisabled}
          value={query}
          placeholder={placeholder}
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
        {(query || value) && !inputDisabled && (
          <button
            type="button"
            aria-label="清空区县"
            title="清空"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        )}

        {open && !inputDisabled && (
          <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 overflow-hidden rounded-xl border border-line bg-surface shadow-[0_10px_28px_rgba(38,33,29,0.14)]">
            {results.length > 0 ? (
              <ul ref={listRef} id={listId} role="listbox" className="max-h-56 overflow-y-auto py-1">
                {results.map((d, i) => {
                  const isSelected = d.code === value;
                  const isActive = i === active;
                  return (
                    <li
                      key={d.code}
                      id={optionId(i)}
                      role="option"
                      aria-selected={isSelected}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => commit(d)}
                      className={`flex cursor-pointer items-center gap-1.5 px-3 py-2 text-[13px] transition-colors ${
                        isActive ? 'bg-surface-2 text-ink' : 'text-ink-2'
                      }`}
                    >
                      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-food">
                        {isSelected && <Icon name="check" className="h-3.5 w-3.5" />}
                      </span>
                      <span className={`truncate ${isSelected ? 'font-semibold text-ink' : ''}`}>{d.name}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-3 py-3 text-[12.5px] text-ink-3">没有匹配的区县</p>
            )}
          </div>
        )}
      </div>
      {!value && hasTyped && !open && citySelected && districts.length > 0 && (
        <p className="text-[11.5px] text-danger">请从列表中选择一个区县</p>
      )}
    </div>
  );
}
