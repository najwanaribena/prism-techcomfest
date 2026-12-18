'use client';

import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { getInstitutions } from '../services/apiClient';
import { useDebouncedValue } from '../hooks/useApi';
import { navigateTo } from '../services/router';
import type { Institution } from '../types/api';
import { formatInstitutionKind } from '../services/formatters';
import { cn } from '@/lib/utils';

const InstitutionLogo = lazy(() =>
  import('./InstitutionLogo').then((m) => ({ default: m.InstitutionLogo }))
);

export function QuickSearch({ size = 'default' }: { size?: 'default' | 'lg' }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Institution[]>([]);
  const [searching, setSearching] = useState(false);
  const debounced = useDebouncedValue(query, 250);
  const boxRef = useRef<HTMLDivElement>(null);
  const q = query.trim();
  const isRupCode = /^\d{5,}$/.test(q);
  const isOcid = q.startsWith('ocds-');

  useEffect(() => {
    const term = debounced.trim();
    if (!term || /^\d{5,}$/.test(term) || term.startsWith('ocds-')) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    getInstitutions({ q: term, limit: 6 })
      .then((res) => !cancelled && setResults(res.data))
      .catch(() => !cancelled && setResults([]))
      .finally(() => !cancelled && setSearching(false));
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const go = (fn: () => void) => {
    fn();
    setQuery('');
    setOpen(false);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!q) return;
    if (isRupCode) return go(() => navigateTo('rup', q));
    if (isOcid) return go(() => navigateTo('tender', q));
    if (/^[KLDIPN]\d+$/i.test(q)) return go(() => navigateTo('instansi', q.toUpperCase()));
    if (results.length > 0) return go(() => navigateTo('instansi', results[0].code));
    go(() => navigateTo('instansi', null, { q }));
  };

  return (
    <div ref={boxRef} className={cn('relative w-full', size === 'lg' ? 'max-w-xl' : 'max-w-md')}>
      <form onSubmit={submit}>
        <Search
          className={cn(
            'pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground',
            size === 'lg' ? 'left-4 size-5' : 'left-3 size-4'
          )}
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder={size === 'lg' ? 'Cari kementerian, pemda, atau kode RUP…' : 'Cari instansi, kode RUP…'}
          aria-label="Cari instansi, kode RUP, atau ID tender"
          className={cn(
            'w-full rounded-md border outline-none transition focus:border-ring focus:bg-background focus:ring-[3px] focus:ring-ring/40',
            size === 'lg'
              ? 'h-13 rounded-xl bg-background pr-4 pl-12 text-base shadow-sm'
              : 'h-9 bg-muted/50 pr-3 pl-9 text-sm'
          )}
        />
      </form>
      {open && q.length > 0 && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-lg border bg-popover text-left shadow-lg animate-fade-up">
          {isRupCode || isOcid ? (
            <button
              type="button"
              onClick={() => go(() => navigateTo(isRupCode ? 'rup' : 'tender', q))}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm hover:bg-accent"
            >
              <span className="truncate">
                Buka {isRupCode ? 'paket RUP' : 'tender'} <span className="font-mono text-primary">{q}</span>
              </span>
              <kbd className="text-xs text-muted-foreground">Enter</kbd>
            </button>
          ) : searching ? (
            <div className="space-y-2 px-3.5 py-3">
              <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-muted" />
            </div>
          ) : results.length > 0 ? (
            <ul className="divide-y">
              {results.map((inst) => (
                <li key={inst.code}>
                  <button
                    type="button"
                    onClick={() => go(() => navigateTo('instansi', inst.code))}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left hover:bg-accent"
                  >
                    <Suspense fallback={<span className="size-7 shrink-0 rounded-md bg-muted" />}>
                      <InstitutionLogo code={inst.code} name={inst.name} size="sm" />
                    </Suspense>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm">{inst.name}</span>
                      <span className="text-xs text-muted-foreground">{formatInstitutionKind(inst.kind)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-3.5 py-3 text-sm text-muted-foreground">Tidak ditemukan.</div>
          )}
        </div>
      )}
    </div>
  );
}
