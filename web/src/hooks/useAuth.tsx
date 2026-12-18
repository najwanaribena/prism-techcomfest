'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { AuthUser } from '../types/forum';
import * as webApi from '../services/webApi';

import { goToAuth } from '../services/router';

export type AuthModalMode = 'login' | 'signup';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  dbConfigured: boolean;
  /** "Lanjutkan dengan Google" is configured on the server. */
  googleEnabled: boolean;
  /** Navigate to the login/signup page (kept under its old name for existing callers). */
  openAuthModal: (mode?: AuthModalMode, message?: string | null) => void;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<webApi.SignupResult>;
  verifyEmail: (email: string, code: string) => Promise<void>;
  resendVerification: (email: string) => Promise<{ resendAfterSeconds: number }>;
  updateAccount: (payload: {
    name?: string;
    current_password?: string;
    new_password?: string;
  }) => Promise<AuthUser>;
  deleteAccount: (confirmEmail: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    webApi
      .fetchMe()
      .then((res) => {
        if (cancelled) return;
        setUser(res.user);
        setDbConfigured(res.dbConfigured);
        setGoogleEnabled(res.googleEnabled);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openAuthModal = useCallback((mode: AuthModalMode = 'login', message: string | null = null) => {
    goToAuth(mode === 'signup' ? 'daftar' : 'masuk', message);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const loggedIn = await webApi.login({ email, password });
    setUser(loggedIn);
    setDbConfigured(true);
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    const result = await webApi.signup({ name, email, password });
    if (result.user) setUser(result.user);
    setDbConfigured(true);
    return result;
  }, []);

  const verifyEmail = useCallback(async (email: string, code: string) => {
    const verified = await webApi.verifyEmail({ email, code });
    setUser(verified);
    setDbConfigured(true);
  }, []);

  const resendVerification = useCallback(async (email: string) => {
    return webApi.resendVerification({ email });
  }, []);

  const updateAccount = useCallback(
    async (payload: { name?: string; current_password?: string; new_password?: string }) => {
      const updated = await webApi.updateAccount(payload);
      setUser(updated);
      return updated;
    },
    []
  );

  const deleteAccount = useCallback(async (confirmEmail: string) => {
    await webApi.deleteAccount(confirmEmail);
    setUser(null);
  }, []);

  const logout = useCallback(async () => {
    await webApi.logout();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        dbConfigured,
        googleEnabled,
        openAuthModal,
        login,
        signup,
        verifyEmail,
        resendVerification,
        updateAccount,
        deleteAccount,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus dipakai di dalam AuthProvider.');
  return ctx;
}
