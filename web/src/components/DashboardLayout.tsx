import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BarChart2,
  BookOpen,
  Building2,
  CalendarClock,
  FileText,
  Home,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Users,
  X,
} from 'lucide-react';
import { getInstitutions } from '../services/apiClient';
import { useDebouncedValue, useLatestDataUpdate } from '../hooks/useApi';
import { useAuth } from '../hooks/useAuth';
import { navigateTo, type SectionName } from '../services/router';
import type { Institution } from '../types/api';
import { formatInstitutionKind } from '../services/formatters';
import { ApiModeBadge, BrandMark } from './ui';

interface DashboardLayoutProps {
  section: Exclude<SectionName, 'landing'>;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: Exclude<SectionName, 'landing'>;
  label: string;
  sub?: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Ringkasan Nasional', icon: LayoutDashboard },
  { id: 'instansi', label: 'Instansi', sub: 'K/L/PD', icon: Building2 },
  { id: 'peringkat', label: 'Peringkat', sub: '2025', icon: BarChart2 },
  { id: 'tender', label: 'Tender', sub: '2014–2023', icon: FileText },
  { id: 'rup', label: 'Rencana RUP', sub: '2026–2027', icon: CalendarClock },
  { id: 'penyedia', label: 'Penyedia', icon: Users },
  { id: 'forum', label: 'Forum', icon: MessageSquare },
  { id: 'sumber', label: 'Sumber & Metodologi', icon: BookOpen },
];

export function DashboardLayout({ section, children }: DashboardLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { label: updateLabel } = useLatestDataUpdate();
  const { user, openAuthModal, logout } = useAuth();
  const [quickQuery, setQuickQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [results, setResults] = useState<Institution[]>([]);
  const [searching, setSearching] = useState(false);
  const debounced = useDebouncedValue(quickQuery, 250);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = debounced.trim();
    if (!q || /^\d{6,}$/.test(q) || q.startsWith('ocds-')) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    getInstitutions({ q, limit: 6 })
      .then((res) => {
        if (!cancelled) {
          setResults(res.data);
          setSearching(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResults([]);
          setSearching(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    setDropdownOpen(false);
    if (/^\d{5,}$/.test(q)) {
      navigateTo('rup', q);
      setQuickQuery('');
      return;
    }
    if (q.startsWith('ocds-')) {
      navigateTo('tender', q);
      setQuickQuery('');
      return;
    }
    if (/^[KLDIPN]\d+$/i.test(q)) {
      navigateTo('instansi', q.toUpperCase());
      setQuickQuery('');
      return;
    }
    if (results.length > 0) {
      navigateTo('instansi', results[0].code);
      setQuickQuery('');
      return;
    }
    navigateTo('instansi', null, { q });
  };

  const handleNav = (id: SectionName) => {
    navigateTo(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
        <button
          type="button"
          onClick={() => handleNav('landing')}
          className="flex items-center gap-2.5 text-left rounded-md"
        >
          <BrandMark />
          <span className="text-[16px] font-bold tracking-tight text-slate-900">
            PRISM
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          aria-label="Tutup menu navigasi"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu utama">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.sub && (
                <span className="ml-2 shrink-0 text-[11px] font-normal text-slate-400">
                  {item.sub}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-4 space-y-3">
        {user ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white uppercase">
                {user.name.slice(0, 1)}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-900">{user.name}</div>
                <div className="truncate text-[11px] text-slate-500">{user.email}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="Keluar"
              aria-label="Keluar dari akun"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              openAuthModal('login');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogIn className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            Masuk / Daftar
          </button>
        )}
        <button
          type="button"
          onClick={() => handleNav('landing')}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <Home className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          Kembali ke beranda
        </button>
        <div className="rounded-md bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 leading-relaxed">
          <div className="font-medium text-slate-800 tabular-nums">{updateLabel}</div>
          <p className="mt-1">
            Lapisan analisis data publik. Indikator bersifat informasi awal, bukan tuduhan.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-slate-200">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full border-r border-slate-200 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
                aria-label="Buka menu navigasi"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div ref={boxRef} className="relative flex-1 max-w-md">
                <form onSubmit={handleQuickSubmit}>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={quickQuery}
                    onFocus={() => setDropdownOpen(true)}
                    onChange={(e) => {
                      setQuickQuery(e.target.value);
                      setDropdownOpen(true);
                    }}
                    placeholder="Cari instansi (D142), kode RUP, atau OCID..."
                    aria-label="Pencarian cepat instansi, kode RUP, atau OCID"
                    className="control-input w-full pl-9 pr-3"
                  />
                </form>

                {dropdownOpen && quickQuery.trim().length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                    {/^\d{5,}$/.test(quickQuery.trim()) ? (
                      <button
                        type="button"
                        onClick={() => {
                          navigateTo('rup', quickQuery.trim());
                          setQuickQuery('');
                          setDropdownOpen(false);
                        }}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs hover:bg-blue-50"
                      >
                        <span className="font-medium text-slate-900">
                          Buka detail paket RUP{' '}
                          <span className="font-mono text-blue-700">{quickQuery.trim()}</span>
                        </span>
                        <span className="text-slate-400">Enter</span>
                      </button>
                    ) : quickQuery.trim().startsWith('ocds-') ? (
                      <button
                        type="button"
                        onClick={() => {
                          navigateTo('tender', quickQuery.trim());
                          setQuickQuery('');
                          setDropdownOpen(false);
                        }}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs hover:bg-blue-50"
                      >
                        <span className="font-medium text-slate-900 truncate">
                          Buka detail tender{' '}
                          <span className="font-mono text-blue-700">{quickQuery.trim()}</span>
                        </span>
                        <span className="text-slate-400">Enter</span>
                      </button>
                    ) : searching ? (
                      <div className="px-3.5 py-3 text-xs text-slate-500">Mencari instansi...</div>
                    ) : results.length > 0 ? (
                      <ul className="divide-y divide-slate-100">
                        {results.map((inst) => (
                          <li key={inst.code}>
                            <button
                              type="button"
                              onClick={() => {
                                navigateTo('instansi', inst.code);
                                setQuickQuery('');
                                setDropdownOpen(false);
                              }}
                              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-blue-50"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-slate-900">
                                  {inst.name}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {formatInstitutionKind(inst.kind)}
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-xs font-semibold text-blue-700">
                                {inst.code}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="px-3.5 py-3 text-xs text-slate-500">
                        Instansi tidak ditemukan. Tekan Enter untuk mencari di daftar instansi.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="shrink-0">
              <ApiModeBadge />
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
