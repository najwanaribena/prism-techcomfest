'use client';

import dynamic from 'next/dynamic';
import { AuthProvider } from '../hooks/useAuth';
import { TooltipProvider } from './ui/tooltip';
import { Toaster } from './ui/sonner';

const App = dynamic(() => import('../App'), {
  ssr: false,
  loading: () => <AppBootSkeleton />,
});

/** First paint while the client bundle loads: the app frame in grey blocks. */
function AppBootSkeleton() {
  return (
    <div className="min-h-screen bg-page" aria-busy="true" aria-label="Memuat PRISM">
      <div className="h-14 border-b bg-background" />
      <div className="mx-auto max-w-5xl space-y-4 px-6 py-10">
        <div className="h-8 w-64 animate-pulse rounded-md bg-zinc-200/70" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded-md bg-zinc-200/70" />
        <div className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-zinc-200/70" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function ClientApp() {
  return (
    <AuthProvider>
      <TooltipProvider delayDuration={150}>
        <App />
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </AuthProvider>
  );
}
