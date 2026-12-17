'use client';

import dynamic from 'next/dynamic';
import { AuthProvider } from '../hooks/useAuth';
import { AuthModal } from './AuthModal';

const App = dynamic(() => import('../App'), {
  ssr: false,
  loading: () => (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="text-sm text-slate-500">Memuat PRISM...</div>
    </div>
  ),
});

export function ClientApp() {
  return (
    <AuthProvider>
      <App />
      <AuthModal />
    </AuthProvider>
  );
}
