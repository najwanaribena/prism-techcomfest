'use client';

import { Suspense, lazy, useEffect, useState } from 'react';
import { parseHashRoute, type ParsedRoute } from './services/router';
import { DashboardLayout } from './components/DashboardLayout';
import { SkeletonRows } from './components/ui';

const LandingPage = lazy(() =>
  import('./views/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const OverviewPage = lazy(() =>
  import('./views/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const MapPage = lazy(() =>
  import('./views/MapPage').then((m) => ({ default: m.MapPage }))
);
const InstitutionsPage = lazy(() =>
  import('./views/InstitutionsPage').then((m) => ({ default: m.InstitutionsPage }))
);
const RankingsPage = lazy(() =>
  import('./views/RankingsPage').then((m) => ({ default: m.RankingsPage }))
);
const TendersPage = lazy(() =>
  import('./views/TendersPage').then((m) => ({ default: m.TendersPage }))
);
const RupPage = lazy(() =>
  import('./views/RupPage').then((m) => ({ default: m.RupPage }))
);
const RealisasiPage = lazy(() =>
  import('./views/RealisasiPage').then((m) => ({ default: m.RealisasiPage }))
);
const SuppliersPage = lazy(() =>
  import('./views/SuppliersPage').then((m) => ({ default: m.SuppliersPage }))
);
const ForumPage = lazy(() =>
  import('./views/ForumPage').then((m) => ({ default: m.ForumPage }))
);
const SourcesPage = lazy(() =>
  import('./views/SourcesPage').then((m) => ({ default: m.SourcesPage }))
);

function PageLoadingFallback() {
  return (
    <div className="panel" aria-busy="true" aria-label="Memuat halaman">
      <SkeletonRows rows={5} />
    </div>
  );
}

function LandingLoadingFallback() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="text-sm text-slate-500">Memuat PRISM...</div>
    </div>
  );
}

export default function App() {
  const [route, setRoute] = useState<ParsedRoute>(() => parseHashRoute(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setRoute(parseHashRoute(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (route.section === 'landing') {
    return (
      <Suspense fallback={<LandingLoadingFallback />}>
        <LandingPage />
      </Suspense>
    );
  }

  return (
    <DashboardLayout section={route.section}>
      <Suspense fallback={<PageLoadingFallback />}>
        {route.section === 'dashboard' && <OverviewPage />}
        {route.section === 'peta' && <MapPage />}
        {route.section === 'instansi' && (
          <InstitutionsPage code={route.id} initialQuery={route.params.get('q') ?? ''} />
        )}
        {route.section === 'peringkat' && <RankingsPage params={route.params} />}
        {route.section === 'tender' && <TendersPage ocid={route.id} params={route.params} />}
        {route.section === 'rup' && <RupPage kodeRup={route.id} params={route.params} />}
        {route.section === 'realisasi' && (
          <RealisasiPage kodePaket={route.id} params={route.params} />
        )}
        {route.section === 'penyedia' && <SuppliersPage id={route.id} />}
        {route.section === 'forum' && <ForumPage topicId={route.id} params={route.params} />}
        {route.section === 'sumber' && <SourcesPage />}
      </Suspense>
    </DashboardLayout>
  );
}
