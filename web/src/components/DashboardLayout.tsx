import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BarChart2,
  BookA,
  BookOpen,
  Building2,
  CalendarClock,
  FilePenLine,
  FileText,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  MessageSquare,
  Receipt,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import { getInstitutions } from '../services/apiClient';
import { useDebouncedValue } from '../hooks/useApi';
import { useAuth } from '../hooks/useAuth';
import { goToAuth, navigateTo, type SectionName } from '../services/router';
import type { Institution } from '../types/api';
import { formatInstitutionKind } from '../services/formatters';
import { cn } from '@/lib/utils';
import { InstitutionLogo } from './InstitutionLogo';
import { ThemeToggle } from './ThemeToggle';
import { Brand, Button } from './ui';
import { LogoutConfirmDialog } from './LogoutConfirmDialog';
import { Sheet, SheetContent, SheetTitle } from './ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

type AppSection = Exclude<SectionName, 'landing' | 'masuk' | 'daftar'>;

interface NavItem {
  id: AppSection;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_GROUPS: Array<{ label: string | null; requiresAuth?: boolean; items: NavItem[] }> = [
  {
    label: null,
    items: [
      { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard },
      { id: 'peta', label: 'Peta', icon: MapIcon },
    ],
  },
  {
    label: 'Cari',
    items: [
      { id: 'instansi', label: 'Instansi', icon: Building2 },
      { id: 'penyedia', label: 'Penyedia', icon: Users },
    ],
  },
  {
    label: 'Pengadaan',
    items: [
      { id: 'rup', label: 'Rencana (RUP)', icon: CalendarClock },
      { id: 'tender', label: 'Tender', icon: FileText },
      { id: 'realisasi', label: 'Realisasi', icon: Receipt },
    ],
  },
  {
    label: 'Lainnya',
    items: [
      { id: 'peringkat', label: 'Peringkat', icon: BarChart2 },
      { id: 'forum', label: 'Forum', icon: MessageSquare },
      { id: 'sumber', label: 'Sumber data', icon: BookOpen },
      { id: 'kamus', label: 'Kamus', icon: BookA },
    ],
  },
  {
    label: 'Saya',
    requiresAuth: true,
    items: [
      { id: 'postingan', label: 'Postingan saya', icon: FilePenLine },
      { id: 'akun', label: 'Pengaturan', icon: Settings },
    ],
  },
];

function SidebarNav({ section, onNavigate }: { section: AppSection; onNavigate: (id: AppSection) => void }) {
  const { user } = useAuth();
  const visibleGroups = NAV_GROUPS.filter((group) => !group.requiresAuth || Boolean(user));

  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Menu utama">
      {visibleGroups.map((group, gi) => (
        <div key={gi} className="space-y-0.5">
          {group.label && (
            <div className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground/80">
              {group.label}
            </div>
          )}
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors',
                  active
                    ? 'bg-accent font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
                )}
              >
                <Icon className={cn('size-4 shrink-0', active && 'text-primary')} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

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
            <ul className="py-1">
              {results.map((inst) => (
                <li key={inst.code}>
                  <button
                    type="button"
                    onClick={() => go(() => navigateTo('instansi', inst.code))}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left hover:bg-accent"
                  >
                    <InstitutionLogo code={inst.code} name={inst.name} size="sm" />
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

function AccountButton() {
  const { user, loading } = useAuth();
  const [confirmLogout, setConfirmLogout] = useState(false);

  if (loading) return <div className="size-8 animate-pulse rounded-full bg-muted" />;
  if (!user) {
    return (
      <div className="flex items-center gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => goToAuth('masuk')}>
          Masuk
        </Button>
        <Button size="sm" className="hidden sm:inline-flex" onClick={() => goToAuth('daftar')}>
          Daftar
        </Button>
      </div>
    );
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-medium uppercase text-primary-foreground"
            aria-label="Menu akun"
          >
            {user.name.slice(0, 1)}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="font-normal">
            <div className="truncate text-sm font-medium">{user.name}</div>
            <div className="truncate text-xs text-muted-foreground">{user.email}</div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => navigateTo('postingan')}>
            <FilePenLine />
            Postingan saya
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => navigateTo('akun')}>
            <Settings />
            Pengaturan
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => navigateTo('forum')}>
            <MessageSquare />
            Forum
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setConfirmLogout(true)}>
            <LogOut />
            Keluar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <LogoutConfirmDialog open={confirmLogout} onOpenChange={setConfirmLogout} />
    </>
  );
}

export function DashboardLayout({ section, children }: { section: AppSection; children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const nav = (id: AppSection) => {
    navigateTo(id);
    setMobileOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-page">
      <aside className="hidden w-60 shrink-0 border-r bg-background lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex h-14 items-center px-5">
          <Brand onClick={() => navigateTo('landing')} />
        </div>
        <SidebarNav section={section} onNavigate={nav} />
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 gap-0 p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <div className="flex h-14 items-center px-5">
            <Brand onClick={() => navigateTo('landing')} />
          </div>
          <SidebarNav section={section} onNavigate={nav} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Buka menu"
            >
              <Menu />
            </Button>
            <QuickSearch />
            <div className="ml-auto flex items-center gap-1.5">
              <ThemeToggle />
              <AccountButton />
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div key={section} className="animate-fade-up">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
