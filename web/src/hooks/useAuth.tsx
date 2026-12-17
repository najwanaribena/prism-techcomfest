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

export type AuthModalMode = 'login' | 'signup';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  dbConfigured: boolean;
  modalOpen: boolean;
  modalMode: AuthModalMode;
  modalMessage: string | null;
  openAuthModal: (mode?: AuthModalMode, message?: string | null) => void;
  closeAuthModal: () => void;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<AuthModalMode>('login');
  const [modalMessage, setModalMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    webApi
      .fetchMe()
      .then((res) => {
        if (cancelled) return;
        setUser(res.user);
        setDbConfigured(res.dbConfigured);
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
    setModalMode(mode);
    setModalMessage(message);
    setModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setModalOpen(false);
    setModalMessage(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const loggedIn = await webApi.login({ email, password });
    setUser(loggedIn);
    setDbConfigured(true);
    setModalOpen(false);
    setModalMessage(null);
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    const created = await webApi.signup({ name, email, password });
    setUser(created);
    setDbConfigured(true);
    setModalOpen(false);
    setModalMessage(null);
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
        modalOpen,
        modalMode,
        modalMessage,
        openAuthModal,
        closeAuthModal,
        login,
        signup,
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
