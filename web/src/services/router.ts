export type SectionName =
  | 'landing'
  | 'dashboard'
  | 'peta'
  | 'instansi'
  | 'peringkat'
  | 'tender'
  | 'rup'
  | 'penyedia'
  | 'realisasi'
  | 'forum'
  | 'sumber'
  | 'kamus'
  | 'postingan'
  | 'akun'
  | 'masuk'
  | 'daftar';

export interface ParsedRoute {
  section: SectionName;
  id: string | null;
  params: URLSearchParams;
}

const VALID_SECTIONS = new Set<SectionName>([
  'landing',
  'dashboard',
  'peta',
  'instansi',
  'peringkat',
  'tender',
  'rup',
  'penyedia',
  'realisasi',
  'forum',
  'sumber',
  'kamus',
  'postingan',
  'akun',
  'masuk',
  'daftar',
]);

/** Event fired after navigateTo() changes the URL (pushState itself fires nothing). */
export const NAVIGATE_EVENT = 'prism:navigate';

function parseSegments(pathPart: string, params: URLSearchParams): ParsedRoute {
  const segments = pathPart.split('/').filter(Boolean);
  const first = segments[0] ?? '';
  if (!first) {
    return { section: 'landing', id: null, params };
  }
  if (VALID_SECTIONS.has(first as SectionName)) {
    const id = segments[1] ? decodeURIComponent(segments.slice(1).join('/')) : null;
    return { section: first as SectionName, id, params };
  }
  return { section: 'dashboard', id: null, params };
}

/** Route of a path URL: /realisasi/{kode}?tahun=2025 */
export function parseRoute(pathname: string, search: string): ParsedRoute {
  return parseSegments(pathname, new URLSearchParams(search));
}

/** Route of an old hash URL (#/realisasi/{kode}?tahun=2025), still accepted for shared links. */
export function parseHashRoute(hash: string): ParsedRoute {
  const cleaned = hash.replace(/^#\/?/, '');
  const [pathPart = '', queryPart = ''] = cleaned.split('?');
  return parseSegments(pathPart, new URLSearchParams(queryPart));
}

export function buildPath(
  section: SectionName,
  id?: string | null,
  query?: Record<string, string | number | undefined | null>
): string {
  const base =
    section === 'landing'
      ? '/'
      : id
        ? `/${section}/${encodeURIComponent(id)}`
        : `/${section}`;
  if (!query) return base;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

/** Current in-app location as a path: "/realisasi/123?tahun=2025". */
export function currentPath(): string {
  return window.location.pathname + window.location.search;
}

/** Go to an in-app path without reloading the page. */
export function navigateToPath(path: string): void {
  if (currentPath() !== path) {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new Event(NAVIGATE_EVENT));
  }
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}

export function navigateTo(
  section: SectionName,
  id?: string | null,
  query?: Record<string, string | number | undefined | null>
): void {
  navigateToPath(buildPath(section, id, query));
}

const AUTH_PATH = /^\/(masuk|daftar)(\/|\?|$)/;

/** In-app path to return to after login: same-origin paths only, never the auth pages. */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/api/') || AUTH_PATH.test(value)) {
    return '/dashboard';
  }
  return value;
}

/** Open the login (or signup) page, then come back to the current page afterwards. */
export function goToAuth(mode: 'masuk' | 'daftar' = 'masuk', reason?: string | null): void {
  const current = currentPath();
  const back = AUTH_PATH.test(current) ? '/' : current;
  navigateTo(mode, null, { kembali: back, alasan: reason ?? undefined });
}
