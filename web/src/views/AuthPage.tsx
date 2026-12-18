import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { ApiClientError } from '../services/apiClient';
import { navigateTo, navigateToPath, safeReturnPath } from '../services/router';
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
  navigateToPath(safeReturnPath(target));
}

export function AuthPage({ mode, params }: { mode: 'masuk' | 'daftar'; params: URLSearchParams }) {
  const { user, loading, dbConfigured, googleEnabled, login, signup, verifyEmail, resendVerification } = useAuth();
  const back = params.get('kembali');
  const reason = params.get('alasan');
  const googleError = GOOGLE_ERRORS[params.get('galat') ?? ''] ?? null;
  const googleHref = `/api/auth/google/start?kembali=${encodeURIComponent(safeReturnPath(back))}`;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // OTP verification step (non-Google signup or unverified login)
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const isLogin = mode === 'masuk';

  useEffect(() => {
    setError(null);
    setNotice(null);
    setPassword('');
    setPendingEmail(null);
    setOtpCode('');
  }, [mode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  // Already signed in (or just signed in / verified): return to where the visitor came from.
  useEffect(() => {
    if (!loading && user) goBack(back);
  }, [loading, user, back]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (isLogin) {
        await login(email, password);
      } else {
        const res = await signup(name, email, password);
        if (res.verificationRequired) {
          setPendingEmail(res.email);
          setOtpCode('');
          setResendCooldown(res.resendAfterSeconds);
          setNotice('Kode verifikasi 6 digit telah dikirim ke email Anda.');
        }
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'email_unverified') {
        setPendingEmail(email.trim().toLowerCase());
        setOtpCode('');
        setResendCooldown(0);
        setNotice('Akun Anda belum diverifikasi. Masukkan kode dari email atau kirim ulang kode baru.');
      } else {
        setError(err instanceof ApiClientError ? err.message : 'Gagal memproses permintaan. Coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEmail) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await verifyEmail(pendingEmail, otpCode);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal memverifikasi kode. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!pendingEmail || resendCooldown > 0 || resending) return;
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      const res = await resendVerification(pendingEmail);
      setResendCooldown(res.resendAfterSeconds);
      setNotice('Kode verifikasi baru telah dikirim. Periksa kotak masuk atau folder spam.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal mengirim ulang kode. Coba lagi.');
    } finally {
      setResending(false);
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
          {pendingEmail ? (
            <>
              <div className="mb-6 text-center">
                <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Mail className="size-5" aria-hidden="true" />
                </div>
                <h1 className="text-2xl font-semibold tracking-tight">Verifikasi email</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Masukkan kode 6 digit yang dikirim ke <span className="font-medium text-foreground">{pendingEmail}</span>.
                </p>
              </div>

              <div className="rounded-xl border bg-card p-6 shadow-xs">
                {notice && (
                  <p className="mb-4 flex items-start gap-2 rounded-md bg-blue-50 px-3 py-2 text-[13px] text-blue-900 dark:bg-blue-950/60 dark:text-blue-200">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {notice}
                  </p>
                )}
                {error && (
                  <p className="mb-4 flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800 dark:bg-red-950/60 dark:text-red-200" role="alert">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {error}
                  </p>
                )}

                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-otp">Kode verifikasi</Label>
                    <Input
                      id="auth-otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus
                      required
                      maxLength={6}
                      placeholder="000000"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="h-11 text-center font-mono text-xl tracking-[0.4em]"
                    />
                    <p className="text-xs text-muted-foreground">Kode berlaku 15 menit. Cek juga folder spam jika belum masuk.</p>
                  </div>

                  <Button type="submit" className="w-full" disabled={submitting || otpCode.length !== 6}>
                    {submitting && <Loader2 className="animate-spin" />}
                    Verifikasi
                  </Button>
                </form>

                <div className="mt-4 flex items-center justify-between border-t pt-4 text-xs">
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || resending}
                    onClick={() => void handleResend()}
                    className="font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
                  >
                    {resending
                      ? 'Mengirim…'
                      : resendCooldown > 0
                        ? `Kirim ulang (${resendCooldown} dtk)`
                        : 'Kirim ulang kode'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingEmail(null);
                      setOtpCode('');
                      setError(null);
                      setNotice(null);
                    }}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    Gunakan email lain
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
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
                  <p className="mb-4 rounded-md bg-blue-50 px-3 py-2 text-[13px] text-blue-900 dark:bg-blue-950/60 dark:text-blue-200">{reason}</p>
                )}
                {!dbConfigured && (
                  <p className="mb-4 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    Fitur akun sedang tidak tersedia.
                  </p>
                )}
                {(error ?? googleError) && (
                  <p className="mb-4 flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800 dark:bg-red-950/60 dark:text-red-200" role="alert">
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
            </>
          )}
        </div>
      </main>
    </div>
  );
}
