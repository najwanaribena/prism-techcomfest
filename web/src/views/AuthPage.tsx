import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { ApiClientError } from '../services/apiClient';
import { navigateTo } from '../services/router';
import { Brand, Button, Input } from '../components/ui';
import { Label } from '../components/ui/label';

function goBack(target: string | null) {
  const hash = target && target.startsWith('#/') && !/^#\/(masuk|daftar)\b/.test(target) ? target : '#/dashboard';
  window.location.hash = hash;
  window.scrollTo({ top: 0 });
}

export function AuthPage({ mode, params }: { mode: 'masuk' | 'daftar'; params: URLSearchParams }) {
  const { user, loading, dbConfigured, login, signup } = useAuth();
  const back = params.get('kembali');
  const reason = params.get('alasan');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLogin = mode === 'masuk';

  useEffect(() => {
    setError(null);
    setPassword('');
  }, [mode]);

  // Already signed in (or just signed in): return to where the visitor came from.
  useEffect(() => {
    if (!loading && user) goBack(back);
  }, [loading, user, back]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (isLogin) await login(email, password);
      else await signup(name, email, password);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal memproses permintaan. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  const switchTo = (next: 'masuk' | 'daftar') =>
    navigateTo(next, null, { kembali: back ?? undefined, alasan: reason ?? undefined });

  return (
    <div className="flex min-h-screen flex-col bg-page">
      <header className="flex h-14 items-center justify-between px-4 sm:px-6">
        <Brand onClick={() => navigateTo('landing')} />
        <Button variant="ghost" size="sm" onClick={() => goBack(back)}>
          <ArrowLeft />
          Kembali
        </Button>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 pt-10 pb-16 sm:pt-16">
        <div className="w-full max-w-sm animate-fade-up">
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">
              {isLogin ? 'Masuk ke PRISM' : 'Buat akun'}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {isLogin ? 'Untuk ikut berdiskusi di forum.' : 'Gratis. Data tetap bisa dibuka tanpa akun.'}
            </p>
          </div>

          <div className="rounded-xl border bg-card p-6 shadow-xs">
            {reason && (
              <p className="mb-4 rounded-md bg-blue-50 px-3 py-2 text-[13px] text-blue-900">{reason}</p>
            )}
            {!dbConfigured && (
              <p className="mb-4 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                Fitur akun sedang tidak tersedia.
              </p>
            )}
            {error && (
              <p className="mb-4 flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800" role="alert">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {error}
              </p>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {!isLogin && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-name">Nama</Label>
                  <Input
                    id="auth-name"
                    required
                    minLength={2}
                    maxLength={80}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="auth-email">Email</Label>
                <Input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="nama@contoh.id"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="auth-password">Kata sandi</Label>
                <Input
                  id="auth-password"
                  type="password"
                  required
                  minLength={isLogin ? 1 : 8}
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  placeholder={isLogin ? undefined : 'Minimal 8 karakter'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={submitting || !dbConfigured}>
                {submitting && <Loader2 className="animate-spin" />}
                {isLogin ? 'Masuk' : 'Daftar'}
              </Button>
            </form>
          </div>

          <p className="mt-5 text-center text-sm text-muted-foreground">
            {isLogin ? 'Belum punya akun? ' : 'Sudah punya akun? '}
            <button
              type="button"
              onClick={() => switchTo(isLogin ? 'daftar' : 'masuk')}
              className="font-medium text-primary hover:underline"
            >
              {isLogin ? 'Daftar' : 'Masuk'}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
