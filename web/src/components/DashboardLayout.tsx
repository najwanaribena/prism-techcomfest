import { useState, type ReactNode } from 'react';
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
  Settings,
  Users,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { goToAuth, navigateTo, type SectionName } from '../services/router';
import { cn } from '@/lib/utils';
import { ThemeToggle } from './ThemeToggle';
import { QuickSearch } from './QuickSearch';
import { Brand, Button } from './ui';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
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

export { QuickSearch };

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
            <div className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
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

export function AccountButton() {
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
            className="rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label="Menu akun"
          >
            <Avatar className="size-8">
              <AvatarImage src={user.avatar_url ?? undefined} alt="" referrerPolicy="no-referrer" />
              <AvatarFallback className="bg-primary text-sm font-medium uppercase text-primary-foreground">
                {user.name.slice(0, 1)}
              </AvatarFallback>
            </Avatar>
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
          <div key={section}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
