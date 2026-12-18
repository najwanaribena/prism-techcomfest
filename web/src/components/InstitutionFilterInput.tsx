'use client';

import { useEffect, useRef, useState } from 'react';
import { Building2, X } from 'lucide-react';
import { getInstitutionDetail, getInstitutions } from '../services/apiClient';
import { useDebouncedValue } from '../hooks/useApi';
import { formatInstitutionKind } from '../services/formatters';
import type { Institution } from '../types/api';
import { InstitutionLogo } from './InstitutionLogo';

interface InstitutionFilterInputProps {
  value: string;
  onChange: (code: string) => void;
  placeholder?: string;
}

export function InstitutionFilterInput({
  value,
  onChange,
  placeholder = 'Filter instansi...',
}: InstitutionFilterInputProps) {
  const [text, setText] = useState('');
  const [selectedName, setSelectedName] = useState<string>('');
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Institution[]>([]);
  const [loading, setLoading] = useState(false);
  const debounced = useDebouncedValue(text, 250);
  const boxRef = useRef<HTMLDivElement>(null);

  // Resolves an initial or external institution code (e.g. from URL param) into its readable name
  useEffect(() => {
    if (!value) {
      setSelectedName('');
      setText('');
      return;
    }
    if (selectedName) return;
    let cancelled = false;
    getInstitutionDetail(value)
      .then((inst) => {
        if (!cancelled) {
          setSelectedName(inst.name);
          setText(inst.name);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedName(value);
          setText(value);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [value, selectedName]);

  useEffect(() => {
    const q = debounced.trim();
    if (!open || !q || (value && q === selectedName)) {
      setOptions([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getInstitutions({ q, limit: 6 })
      .then((res) => {
        if (!cancelled) {
          setOptions(res.data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOptions([]);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, open, value, selectedName]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const handleSelect = (inst: Institution) => {
    setSelectedName(inst.name);
    setText(inst.name);
    setOpen(false);
    onChange(inst.code);
  };

  const handleClear = () => {
    setSelectedName('');
    setText('');
    setOptions([]);
    setOpen(false);
    onChange('');
  };

  return (
    <div ref={boxRef} className="relative w-56">
      <Building2
        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        type="text"
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          setOpen(true);
          if (!next.trim() && value) {
            setSelectedName('');
            onChange('');
          }
        }}
        placeholder={placeholder}
        aria-label="Filter instansi"
        className="control-input w-full pl-8 pr-7 text-sm"
      />
      {(text || value) && (
        <button
          type="button"
          onClick={handleClear}
          aria-label="Hapus filter instansi"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {open && text.trim().length > 0 && text.trim() !== selectedName && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-lg border bg-popover shadow-lg animate-fade-up">
          {loading ? (
            <div className="px-3 py-2.5 text-xs text-muted-foreground">Mencari instansi...</div>
          ) : options.length > 0 ? (
            <ul className="divide-y divide-border">
              {options.map((inst) => (
                <li key={inst.code}>
                  <button
                    type="button"
                    onClick={() => handleSelect(inst)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-accent transition-colors"
                  >
                    <InstitutionLogo code={inst.code} name={inst.name} size="xs" />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-xs font-medium text-foreground">
                        {inst.name}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {formatInstitutionKind(inst.kind)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-3 py-2.5 text-xs text-muted-foreground">
              Instansi tidak ditemukan.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
