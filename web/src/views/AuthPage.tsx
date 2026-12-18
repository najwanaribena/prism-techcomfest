import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { ApiClientError } from '../services/apiClient';
import { navigateTo, navigateToPath, safeReturnPath } from '../services/router';
import { Brand, BrandMark, Button, Input } from '../components/ui';
import { Label } from '../components/ui/label';
import { OtpInput } from '../components/OtpInput';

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
  const [showPassword, setShowPassword] = useState(false);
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
    setShowPassword(false);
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
        }
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'email_unverified') {
        setPendingEmail(email.trim().toLowerCase());
        setOtpCode('');
        setResendCooldown(0);
      } else {
        setError(err instanceof ApiClientError ? err.message : 'Gagal memproses permintaan. Coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submitOtp = async (codeToVerify: string) => {
    if (!pendingEmail || submitting || codeToVerify.length !== 6) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await verifyEmail(pendingEmail, codeToVerify);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal memverifikasi kode. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitOtp(otpCode);
  };

  const handleResend = async () => {
    if (!pendingEmail || resendCooldown > 0 || resending) return;
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      const res = await resendVerification(pendingEmail);
      setResendCooldown(res.resendAfterSeconds);
      setNotice('Kode baru terkirim.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal mengirim ulang kode. Coba lagi.');
    } finally {
      setResending(false);
    }
  };

  const switchTo = (next: 'masuk' | 'daftar') =>
    navigateTo(next, null, { kembali: back ?? undefined, alasan: reason ?? undefined });

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      {/* Left half: custom PRISM editorial illustration (distinct per mode) */}
      <aside className="relative hidden p-3 lg:flex">
        <div className="relative flex w-full flex-col justify-between overflow-hidden rounded-2xl bg-[#0b2f66] p-8 text-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={mode}
            src={isLogin ? '/auth-login.jpg?v=2' : '/auth-signup.jpg?v=2'}
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-300"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#071f45]/75 via-[#0b2f66]/10 to-[#071f45]/90"
          />

          <div className="relative z-10 flex items-center">
            <button
              type="button"
              onClick={() => navigateTo('landing')}
              className="inline-flex items-center gap-2.5 rounded-lg px-1 py-0.5 text-white transition-opacity hover:opacity-90"
            >
              <BrandMark size={30} />
              <span className="translate-y-0.5 text-[18px] font-semibold tracking-tight">Prism</span>
            </button>
          </div>

          <div className="relative z-10 max-w-sm">
            <h2 className="text-xl leading-snug font-semibold tracking-tight text-white">
              {isLogin
                ? 'Belanja publik, terbuka untuk semua.'
                : 'Ikut kawal belanja publik Indonesia.'}
            </h2>
          </div>
        </div>
      </aside>

      {/* Right half: auth form / OTP verification */}
      <div className="flex min-h-screen flex-col">
        <header className="flex h-16 items-center justify-between px-5 sm:px-8">
          <div className="lg:hidden">
            <Brand onClick={() => navigateTo('landing')} />
          </div>
          <div className="ml-auto">
            <Button variant="ghost" size="sm" onClick={() => goBack(back)}>
              <ArrowLeft />
              Kembali
            </Button>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-5 pt-2 pb-12 sm:px-8">
          <div className="w-full max-w-[380px] animate-fade-up">
            {pendingEmail ? (
              <div>
                <div className="mb-6">
                  <h1 className="text-2xl font-semibold tracking-tight">Cek email Anda</h1>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    Kode 6 digit dikirim ke <span className="font-medium text-foreground">{pendingEmail}</span>.
                  </p>
                </div>

                {notice && (
                  <p className="mb-4 text-xs text-primary">{notice}</p>
                )}
                {error && (
                  <p
                    className="mb-4 flex items-start gap-2 rounded-lg bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800 dark:bg-red-950/60 dark:text-red-200"
                    role="alert"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {error}
                  </p>
                )}

                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <OtpInput
                    value={otpCode}
                    onChange={(next) => {
                      setOtpCode(next);
                      if (error) setError(null);
                    }}
                    onComplete={(code) => void submitOtp(code)}
                    disabled={submitting}
                    hasError={Boolean(error)}
                  />

                  <Button type="submit" className="h-10 w-full" disabled={submitting || otpCode.length !== 6}>
                    {submitting && <Loader2 className="animate-spin" />}
                    Verifikasi
                  </Button>
                </form>

                <div className="mt-5 flex items-center justify-between text-xs">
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
                        : 'Kirim ulang'}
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
                    Ganti email
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="mb-6">
                  <h1 className="text-2xl font-semibold tracking-tight sm:text-[26px]">
                    {isLogin ? 'Masuk' : 'Buat akun'}
                  </h1>
                </div>

                {reason && (
                  <p className="mb-4 rounded-lg bg-blue-50 px-3.5 py-2.5 text-[13px] text-blue-900 dark:bg-blue-950/60 dark:text-blue-200">
                    {reason}
                  </p>
                )}
                {!dbConfigured && (
                  <p className="mb-4 flex items-start gap-2 rounded-lg bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    Fitur akun sedang tidak tersedia.
                  </p>
                )}
                {(error ?? googleError) && (
                  <p
                    className="mb-4 flex items-start gap-2 rounded-lg bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800 dark:bg-red-950/60 dark:text-red-200"
                    role="alert"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {error ?? googleError}
                  </p>
                )}

                {googleEnabled && (
                  <>
                    <Button asChild variant="outline" className="h-10 w-full">
                      <a href={googleHref}>
                        <GoogleLogo />
                        {isLogin ? 'Lanjutkan dengan Google' : 'Daftar dengan Google'}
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
                        placeholder="Nama lengkap"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="h-10"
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
                      className="h-10"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-password">Kata sandi</Label>
                    <div className="relative">
                      <Input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={isLogin ? 1 : 8}
                        autoComplete={isLogin ? 'current-password' : 'new-password'}
                        placeholder={isLogin ? 'Masukkan kata sandi' : 'Minimal 8 karakter'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="h-10 pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                        className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>
                  <Button type="submit" className="h-10 w-full" disabled={submitting || !dbConfigured}>
                    {submitting && <Loader2 className="animate-spin" />}
                    {isLogin ? 'Masuk' : 'Daftar'}
                  </Button>
                </form>

                <p className="mt-6 text-center text-sm text-muted-foreground">
                  {isLogin ? 'Belum punya akun? ' : 'Sudah punya akun? '}
                  <button
                    type="button"
                    onClick={() => switchTo(isLogin ? 'daftar' : 'masuk')}
                    className="font-medium text-primary hover:underline"
                  >
                    {isLogin ? 'Daftar' : 'Masuk'}
                  </button>
                </p>
                <p className="mt-4 text-center text-xs text-muted-foreground">
                  {isLogin ? 'Lihat ' : 'Dengan mendaftar, Anda menyetujui '}
                  <a href="/ketentuan" className="underline hover:text-foreground">
                    Ketentuan Layanan
                  </a>{' '}
                  dan{' '}
                  <a href="/privasi" className="underline hover:text-foreground">
                    Kebijakan Privasi
                  </a>
                  .
                </p>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
