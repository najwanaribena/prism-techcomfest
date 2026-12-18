import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { ApiClientError } from '../services/apiClient';
import { navigateTo } from '../services/router';
import { Brand, Button, Input } from '../components/ui';
import { Label } from '../components/ui/label';

const GOOGLE_ERRORS: Record<string, string> = {
  google_off: 'Masuk dengan Google belum diaktifkan di server.',
  google_batal: 'Masuk dengan Google dibatalkan.',
  google_sesi: 'Sesi masuk sudah kedaluwarsa. Coba lagi.',
  google_email: 'Email akun Google ini belum terverifikasi oleh Google.',
  google_akun: 'Email ini sudah terhubung dengan akun Google lain.',
  google_gagal: 'Gagal masuk dengan Google. Coba lagi.',
};

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="size-[18px]">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function goBack(target: string | null) {
  const hash = target && target.startsWith('#/') && !/^#\/(masuk|daftar)\b/.test(target) ? target : '#/dashboard';
  window.location.hash = hash;
  window.scrollTo({ top: 0 });
}

export function AuthPage({ mode, params }: { mode: 'masuk' | 'daftar'; params: URLSearchParams }) {
  const { user, loading, dbConfigured, googleEnabled, login, signup } = useAuth();
  const back = params.get('kembali');
  const reason = params.get('alasan');
  const googleError = GOOGLE_ERRORS[params.get('galat') ?? ''] ?? null;
  const googleHref = `/api/auth/google/start?kembali=${encodeURIComponent(back ?? '#/dashboard')}`;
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
            {(error ?? googleError) && (
              <p className="mb-4 flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800" role="alert">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {error ?? googleError}
              </p>
            )}

            {googleEnabled && (
              <>
                <Button asChild variant="outline" className="w-full">
                  <a href={googleHref}>
                    <GoogleLogo />
                    {isLogin ? 'Masuk dengan Google' : 'Daftar dengan Google'}
                  </a>
                </Button>
                <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  atau dengan email
                  <span className="h-px flex-1 bg-border" />
                </div>
              </>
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
          <p className="mt-3 text-center text-xs text-muted-foreground">
            {isLogin ? 'Lihat ' : 'Dengan mendaftar, Anda menyetujui '}
            <a href="/ketentuan" className="underline hover:text-foreground">Ketentuan Layanan</a> dan{' '}
            <a href="/privasi" className="underline hover:text-foreground">Kebijakan Privasi</a>.
          </p>
        </div>
      </main>
    </div>
  );
}
