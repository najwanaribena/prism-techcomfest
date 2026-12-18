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
  'masuk',
  'daftar',
]);

export function parseHashRoute(hash: string): ParsedRoute {
  const cleaned = hash.replace(/^#\/?/, '');
  const [pathPart = '', queryPart = ''] = cleaned.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const first = segments[0] ?? '';
  const params = new URLSearchParams(queryPart);

  if (!first) {
    return { section: 'landing', id: null, params };
  }
  if (VALID_SECTIONS.has(first as SectionName)) {
    const id = segments[1] ? decodeURIComponent(segments.slice(1).join('/')) : null;
    return { section: first as SectionName, id, params };
  }
  return { section: 'dashboard', id: null, params };
}

export function buildHashPath(
  section: SectionName,
  id?: string | null,
  query?: Record<string, string | number | undefined | null>
): string {
  const base =
    section === 'landing'
      ? '#/'
      : id
        ? `#/${section}/${encodeURIComponent(id)}`
        : `#/${section}`;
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

export function navigateTo(
  section: SectionName,
  id?: string | null,
  query?: Record<string, string | number | undefined | null>
): void {
  const target = buildHashPath(section, id, query);
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}

/** Open the login (or signup) page, then come back to the current page afterwards. */
export function goToAuth(mode: 'masuk' | 'daftar' = 'masuk', reason?: string | null): void {
  const current = window.location.hash || '#/';
  const back = /^#\/(masuk|daftar)\b/.test(current) ? '#/' : current;
  navigateTo(mode, null, { kembali: back, alasan: reason ?? undefined });
}
