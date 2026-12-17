'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useAuth, type AuthModalMode } from '../hooks/useAuth';
import { ApiClientError } from '../services/apiClient';
import { BrandMark } from './ui';

export function AuthModal() {
  const { modalOpen, modalMode, modalMessage, dbConfigured, closeAuthModal, login, signup } =
    useAuth();
  const [mode, setMode] = useState<AuthModalMode>(modalMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (modalOpen) {
      setMode(modalMode);
      setError(null);
      setPassword('');
    }
  }, [modalOpen, modalMode]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, closeAuthModal]);

  if (!modalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await signup(name, email, password);
      }
      setName('');
      setEmail('');
      setPassword('');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Gagal memproses permintaan. Silakan coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/40"
        onClick={closeAuthModal}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <BrandMark size={24} />
            <h2 id="auth-modal-title" className="text-base font-semibold text-slate-900">
              {mode === 'login' ? 'Masuk ke PRISM' : 'Daftar akun PRISM'}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Tutup jendela akun"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {/* Tabs */}
          <div className="grid grid-cols-2 rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded py-1.5 transition-colors ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`rounded py-1.5 transition-colors ${
                mode === 'signup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Daftar
            </button>
          </div>

          {modalMessage && (
            <p className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
              {modalMessage}
            </p>
          )}

          {!dbConfigured && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Database akun belum dikonfigurasi (<code className="font-mono">DATABASE_URL</code>).
                Halaman data pengadaan publik tetap bisa diakses tanpa login.
              </span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div className="space-y-1">
                <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700">
                  Nama tampilan
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama Anda"
                  className="control-input w-full px-3"
                />
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@contoh.id"
                className="control-input w-full px-3"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
                Kata sandi
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'signup' ? 8 : 1}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'Minimal 8 karakter' : 'Masukkan kata sandi'}
                className="control-input w-full px-3"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !dbConfigured}
              className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-55 transition-colors"
            >
              {submitting
                ? mode === 'login'
                  ? 'Memproses masuk…'
                  : 'Mendaftarkan akun…'
                : mode === 'login'
                  ? 'Masuk'
                  : 'Buat Akun'}
            </button>
          </form>

          <p className="text-[11px] leading-relaxed text-slate-500">
            Akun digunakan untuk membuat topik dan berkomentar di forum diskusi publik PRISM. Seluruh
            data pengadaan tetap terbuka dibaca tanpa login.
          </p>
        </div>
      </div>
    </div>
  );
}
