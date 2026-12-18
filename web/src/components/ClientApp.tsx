'use client';

import dynamic from 'next/dynamic';
import App from '../App';
import { AuthProvider } from '../hooks/useAuth';
import { seedApiCache } from '../services/apiClient';
import { TooltipProvider } from './ui/tooltip';

const Toaster = dynamic(() => import('./ui/sonner').then((m) => m.Toaster), {
  ssr: false,
});

export function ClientApp({
  initialPathname = '/',
  initialSearch = '',
  initialCache,
}: {
  initialPathname?: string;
  initialSearch?: string;
  initialCache?: Record<string, unknown>;
}) {
  // Seed synchronously so both SSR and first client render share identical data (zero flash, zero hydration mismatch).
  seedApiCache(initialCache);

  return (
    <AuthProvider>
      <TooltipProvider delayDuration={150}>
        <App initialPathname={initialPathname} initialSearch={initialSearch} />
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </AuthProvider>
  );
}
