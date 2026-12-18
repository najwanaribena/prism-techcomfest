'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, Loader2, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

export interface MultiSelectOption {
  value: string;
  label: string;
  hint?: string;
}

const DEFAULT_MAX_VISIBLE = 80;

export function MultiSelectFilter({
  label,
  hideLabel = false,
  className,
  placeholder,
  options,
  selected,
  onChange,
  disabled = false,
  loading = false,
  searchable,
  searchQuery,
  onSearchQueryChange,
  searchPlaceholder = 'Cari…',
  emptyText = 'Tidak ada pilihan.',
  maxVisible = DEFAULT_MAX_VISIBLE,
  labelMap,
}: {
  label: string;
  hideLabel?: boolean;
  className?: string;
  placeholder: string;
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  loading?: boolean;
  searchable?: boolean;
  /** Controlled search query when the parent fetches options remotely. */
  searchQuery?: string;
  onSearchQueryChange?: (value: string) => void;
  searchPlaceholder?: string;
  emptyText?: string;
  maxVisible?: number;
  /** Optional fallback labels for selected values not currently present in `options`. */
  labelMap?: ReadonlyMap<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [localQuery, setLocalQuery] = useState('');
  const query = onSearchQueryChange ? (searchQuery ?? '') : localQuery;
  const setQuery = onSearchQueryChange ?? setLocalQuery;

  const showSearch = searchable ?? (options.length > 6 || Boolean(onSearchQueryChange));
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const optionLabelByValue = useMemo(() => {
    const map = new Map<string, string>();
    if (labelMap) {
      for (const [k, v] of labelMap) map.set(k, v);
    }
    for (const o of options) map.set(o.value, o.label);
    return map;
  }, [options, labelMap]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list =
      !needle || onSearchQueryChange
        ? options
        : options.filter(
            (o) => o.label.toLowerCase().includes(needle) || o.value.toLowerCase().includes(needle)
          );
    // Keep selected options at the top when no search filter is active so users can easily uncheck them.
    if (!needle && selected.length > 0) {
      const picked: MultiSelectOption[] = [];
      const rest: MultiSelectOption[] = [];
      const seen = new Set<string>();
      for (const o of list) {
        if (selectedSet.has(o.value)) {
          picked.push(o);
          seen.add(o.value);
        } else {
          rest.push(o);
        }
      }
      for (const val of selected) {
        if (!seen.has(val)) {
          picked.push({ value: val, label: optionLabelByValue.get(val) ?? val });
        }
      }
      return [...picked, ...rest];
    }
    return list;
  }, [options, query, onSearchQueryChange, selected, selectedSet, optionLabelByValue]);

  const visible = filtered.slice(0, maxVisible);
  const truncated = filtered.length - visible.length;

  const toggle = (value: string) => {
    if (selectedSet.has(value)) {
      onChange(selected.filter((v) => v !== value));
    } else {
      onChange([...selected, value]);
    }
  };

  const summaryText = useMemo(() => {
    if (selected.length === 0) return placeholder;
    if (selected.length === 1) return optionLabelByValue.get(selected[0]!) ?? selected[0]!;
    const first = optionLabelByValue.get(selected[0]!) ?? selected[0]!;
    return `${first} (+${selected.length - 1})`;
  }, [selected, placeholder, optionLabelByValue]);

  return (
    <div className={cn('min-w-0', !hideLabel && 'space-y-1.5', className)}>
      {!hideLabel && (
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-medium text-muted-foreground">{label}</span>
          {selected.length > 0 && (
            <span className="inline-flex items-center rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary tabular-nums">
              +{selected.length}
            </span>
          )}
        </div>
      )}
      <Popover
        open={disabled ? false : open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next && !onSearchQueryChange) setLocalQuery('');
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={label}
            className={cn(
              'flex h-9 w-full items-center justify-between gap-2 rounded-md border bg-background px-3 text-left text-sm shadow-xs transition outline-none',
              'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40',
              disabled
                ? 'cursor-not-allowed bg-muted/40 text-muted-foreground opacity-75'
                : 'hover:bg-accent/40',
              selected.length === 0 ? 'text-muted-foreground' : 'text-foreground'
            )}
          >
            <span className="truncate">{summaryText}</span>
            <span className="flex shrink-0 items-center gap-1">
              {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />}
              <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0">
          {showSearch && (
            <div className="relative border-b p-2">
              <Search
                className="pointer-events-none absolute top-1/2 left-4.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 bg-background pr-7 pl-8 text-xs"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          )}

          {selected.length > 0 && (
            <div className="flex items-center justify-between border-b bg-muted/30 px-3 py-1.5 text-xs">
              <span className="text-muted-foreground">{selected.length} dipilih</span>
              <button
                type="button"
                onClick={() => onChange([])}
                className="font-medium text-primary hover:underline"
              >
                Bersihkan
              </button>
            </div>
          )}

          <div className="max-h-64 overflow-y-auto p-1">
            {loading && visible.length === 0 ? (
              <div className="flex items-center gap-2 px-2.5 py-4 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                Memuat pilihan…
              </div>
            ) : visible.length === 0 ? (
              <div className="px-2.5 py-4 text-center text-xs text-muted-foreground">{emptyText}</div>
            ) : (
              <>
                {visible.map((opt) => {
                  const checked = selectedSet.has(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className={cn(
                        'flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-1.5 text-xs transition-colors hover:bg-accent',
                        checked && 'bg-accent/60'
                      )}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggle(opt.value)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0 flex-1 leading-snug">
                        <span className="block break-words text-foreground">{opt.label}</span>
                        {opt.hint && <span className="block text-[11px] text-muted-foreground">{opt.hint}</span>}
                      </span>
                    </label>
                  );
                })}
                {truncated > 0 && (
                  <div className="px-2.5 py-2 text-center text-[11px] text-muted-foreground">
                    Menampilkan {visible.length} dari {filtered.length} pilihan — ketik untuk mempersempit.
                  </div>
                )}
              </>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
