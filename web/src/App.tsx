'use client';

import { Suspense, lazy, useEffect, useState } from 'react';
import { NAVIGATE_EVENT, buildPath, parseHashRoute, parseRoute, type ParsedRoute } from './services/router';
import { DashboardLayout } from './components/DashboardLayout';
import { PageSkeleton } from './components/ui';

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
const AuthPage = lazy(() =>
  import('./views/AuthPage').then((m) => ({ default: m.AuthPage }))
);
const SourcesPage = lazy(() =>
  import('./views/SourcesPage').then((m) => ({ default: m.SourcesPage }))
);
const GlossaryPage = lazy(() =>
  import('./views/GlossaryPage').then((m) => ({ default: m.GlossaryPage }))
);
const AccountPage = lazy(() =>
  import('./views/AccountPage').then((m) => ({ default: m.AccountPage }))
);
const MyPostsPage = lazy(() =>
  import('./views/MyPostsPage').then((m) => ({ default: m.MyPostsPage }))
);

function LandingLoadingFallback() {
  return <div className="min-h-screen bg-background" aria-busy="true" />;
}

export default function App() {
  const [route, setRoute] = useState<ParsedRoute>(() => {
    // Old links (/#/realisasi/123) move to the path form (/realisasi/123) without a reload.
    if (window.location.hash.startsWith('#/')) {
      const legacy = parseHashRoute(window.location.hash);
      window.history.replaceState(null, '', buildPath(legacy.section, legacy.id, Object.fromEntries(legacy.params)));
    }
    return parseRoute(window.location.pathname, window.location.search);
  });

  useEffect(() => {
    const onLocationChange = () => setRoute(parseRoute(window.location.pathname, window.location.search));
    window.addEventListener('popstate', onLocationChange);
    window.addEventListener(NAVIGATE_EVENT, onLocationChange);
    return () => {
      window.removeEventListener('popstate', onLocationChange);
      window.removeEventListener(NAVIGATE_EVENT, onLocationChange);
    };
  }, []);

  if (route.section === 'masuk' || route.section === 'daftar') {
    return (
      <Suspense fallback={<LandingLoadingFallback />}>
        <AuthPage mode={route.section} params={route.params} />
      </Suspense>
    );
  }

  if (route.section === 'landing') {
    return (
      <Suspense fallback={<LandingLoadingFallback />}>
        <LandingPage />
      </Suspense>
    );
  }

  return (
    <DashboardLayout section={route.section}>
      <Suspense fallback={<PageSkeleton />}>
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
        {route.section === 'kamus' && <GlossaryPage />}
        {route.section === 'postingan' && <MyPostsPage />}
        {route.section === 'akun' && <AccountPage />}
      </Suspense>
    </DashboardLayout>
  );
}
