import { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, LogOut, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';
import { ApiClientError } from '../services/apiClient';
import { formatDateWib } from '../services/formatters';
import { goToAuth, navigateTo } from '../services/router';
import { Button, EmptyState, Input, PageHeader, PageSkeleton, Section, Tag } from '../components/ui';
import { Label } from '../components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { LogoutConfirmDialog } from '../components/LogoutConfirmDialog';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';

export function AccountPage() {
  const { user, loading, updateAccount, deleteAccount } = useAuth();

  const [name, setName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [confirmLogout, setConfirmLogout] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteEmailInput, setDeleteEmailInput] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (user) setName(user.name);
  }, [user]);

  if (loading) return <PageSkeleton />;

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Pengaturan" />
        <Section>
          <EmptyState
            title="Belum masuk"
            description="Masuk terlebih dahulu untuk mengelola akun Anda."
            action={<Button onClick={() => goToAuth('masuk')}>Masuk</Button>}
          />
        </Section>
      </div>
    );
  }

  const nameChanged = name.trim() !== user.name && name.trim().length >= 2;

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameError(null);
    setSavingName(true);
    try {
      await updateAccount({ name: name.trim() });
      toast.success('Nama berhasil disimpan.');
    } catch (err) {
      setNameError(err instanceof ApiClientError ? err.message : 'Gagal menyimpan nama.');
    } finally {
      setSavingName(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 8) {
      setPasswordError('Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    setSavingPassword(true);
    try {
      await updateAccount({
        ...(user.has_password ? { current_password: currentPassword } : {}),
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success(user.has_password ? 'Kata sandi diperbarui.' : 'Kata sandi berhasil diatur.');
    } catch (err) {
      setPasswordError(err instanceof ApiClientError ? err.message : 'Gagal memperbarui kata sandi.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    setDeleting(true);
    try {
      await deleteAccount(deleteEmailInput.trim());
      setDeleteOpen(false);
      toast.success('Akun berhasil dihapus.');
      navigateTo('dashboard');
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Gagal menghapus akun.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Pengaturan" />

      {/* Profil */}
      <Section title="Profil" bodyClassName="px-5 pb-5 space-y-4">
        <div className="flex items-center gap-3.5">
          <Avatar className="size-11">
            <AvatarImage src={user.avatar_url ?? undefined} alt="" referrerPolicy="no-referrer" />
            <AvatarFallback className="bg-primary text-base font-semibold uppercase text-primary-foreground">
              {user.name.slice(0, 1)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div className="truncate font-medium">{user.name}</div>
            <div className="truncate text-sm text-muted-foreground">{user.email}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {user.has_google && <Tag tone="blue">Google</Tag>}
          {user.has_password && <Tag>Email &amp; sandi</Tag>}
          <span>Bergabung {formatDateWib(user.created_at)}</span>
        </div>

        {nameError && (
          <p
            className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/60 dark:text-red-200"
            role="alert"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {nameError}
          </p>
        )}

        <form onSubmit={handleSaveName} className="space-y-3 border-t pt-4">
          <div className="space-y-1.5">
            <Label htmlFor="account-name">Nama tampilan</Label>
            <Input
              id="account-name"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="account-email">Email</Label>
            <Input id="account-email" value={user.email} disabled className="bg-muted/50" />
          </div>
          <div>
            <Button type="submit" size="sm" disabled={!nameChanged || savingName}>
              {savingName && <Loader2 className="animate-spin" />}
              Simpan
            </Button>
          </div>
        </form>
      </Section>

      {/* Kata sandi */}
      <Section
        title={user.has_password ? 'Ubah kata sandi' : 'Atur kata sandi'}
        description={user.has_password ? undefined : 'Tambahkan kata sandi agar bisa masuk juga dengan email.'}
        bodyClassName="px-5 pb-5 space-y-4"
      >
        {passwordError && (
          <p
            className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/60 dark:text-red-200"
            role="alert"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {passwordError}
          </p>
        )}
        <form onSubmit={handleSavePassword} className="space-y-3">
          {user.has_password && (
            <div className="space-y-1.5">
              <Label htmlFor="pw-current">Kata sandi saat ini</Label>
              <Input
                id="pw-current"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pw-new">Kata sandi baru</Label>
              <div className="relative">
                <Input
                  id="pw-new"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Minimal 8 karakter"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw-confirm">Ulangi kata sandi baru</Label>
              <Input
                id="pw-confirm"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Button type="submit" size="sm" disabled={savingPassword || !newPassword || !confirmPassword}>
              {savingPassword && <Loader2 className="animate-spin" />}
              {user.has_password ? 'Perbarui kata sandi' : 'Simpan kata sandi'}
            </Button>
          </div>
        </form>
      </Section>

      {/* Sesi & hapus akun */}
      <Section title="Sesi & akun" bodyClassName="px-5 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" size="sm" onClick={() => setConfirmLogout(true)}>
            <LogOut />
            Keluar
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => {
              setDeleteEmailInput('');
              setDeleteError(null);
              setDeleteOpen(true);
            }}
          >
            <Trash2 />
            Hapus akun
          </Button>
        </div>
      </Section>

      <LogoutConfirmDialog
        open={confirmLogout}
        onOpenChange={setConfirmLogout}
        onLoggedOut={() => navigateTo('dashboard')}
      />

      <Dialog open={deleteOpen} onOpenChange={(next) => !deleting && setDeleteOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus akun secara permanen?</DialogTitle>
            <DialogDescription>
              Akun serta topik dan komentar forum Anda akan dihapus dan tidak dapat dikembalikan.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleDeleteAccount} className="space-y-4">
            {deleteError && (
              <p
                className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/60 dark:text-red-200"
                role="alert"
              >
                {deleteError}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="delete-confirm-email">
                Ketik <span className="font-mono">{user.email}</span> untuk konfirmasi
              </Label>
              <Input
                id="delete-confirm-email"
                type="email"
                required
                placeholder={user.email}
                value={deleteEmailInput}
                onChange={(e) => setDeleteEmailInput(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)} disabled={deleting}>
                Batal
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={deleting || deleteEmailInput.trim().toLowerCase() !== user.email.toLowerCase()}
              >
                {deleting && <Loader2 className="animate-spin" />}
                Hapus akun
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
