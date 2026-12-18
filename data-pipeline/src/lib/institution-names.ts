// Deterministic rules for matching institution names to LKPP K/L/PD codes.
// No fuzzy/similarity matching: a name either maps exactly (after these rules) or stays unmatched.

export type InstitutionKind = 'kementerian' | 'lembaga' | 'provinsi' | 'kabupaten' | 'kota' | 'lainnya';

/** Lookup key: Unicode-normalised, lower case, single spaces. Nothing else is changed. */
export function normalizeName(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

const PEMDA_PREFIX = /^pemerintah daerah (provinsi|kabupaten|kota) /;

/** Kind of an institution in the official LKPP list, from its code prefix and official name. */
export function kindFromOfficial(code: string, officialName: string): InstitutionKind {
  const m = normalizeName(officialName).match(PEMDA_PREFIX);
  if (m) return m[1] as InstitutionKind;
  if (code.startsWith('K')) return 'kementerian';
  if (code.startsWith('L')) return 'lembaga';
  return 'lainnya';
}

/** Leading letters of a code, e.g. "PT6" -> "PT", "D142" -> "D". */
export function codePrefix(code: string): string {
  return code.match(/^[A-Z]+/)?.[0] ?? '';
}

const KIND_HINTS: Record<string, 'provinsi' | 'kabupaten' | 'kota'> = {
  provinsi: 'provinsi',
  kabupaten: 'kabupaten',
  kota: 'kota',
};

/**
 * Rewrites a local-government name as written in other sources into the official LKPP form
 * ("Pemerintah Daerah Kabupaten X"), normalised. Returns null when the name is not a pemda name.
 *
 * Handles: "Kabupaten X", "Kab. X", "KAB. X", "Kota X", "Provinsi X", "Prov. X",
 * and a bare "X" when the source gives the kind separately (kindHint, e.g. jenis_klpd = PROVINSI).
 */
export function pemdaKey(name: string, kindHint?: string): string | null {
  const n = normalizeName(name);
  if (PEMDA_PREFIX.test(n)) return n;

  const prefixed = n.match(/^(kabupaten|kab\.|kota|provinsi|prov\.)\s+(.+)$/);
  if (prefixed) {
    const word = prefixed[1]!;
    const kind = word.startsWith('kab') ? 'kabupaten' : word.startsWith('prov') ? 'provinsi' : 'kota';
    return `pemerintah daerah ${kind} ${prefixed[2]}`;
  }

  const hinted = kindHint ? KIND_HINTS[normalizeName(kindHint)] : undefined;
  return hinted ? `pemerintah daerah ${hinted} ${n}` : null;
}

export interface MatchResult {
  code: string | null;
  method: 'exact' | 'rule' | 'unmatched';
  key: string;
}

/**
 * Match a name (and optional kind label) from another source against the official list.
 * `officialByKey` maps normalizeName(official name) -> code.
 */
export function matchInstitution(
  name: string,
  kindHint: string | undefined,
  officialByKey: ReadonlyMap<string, string>,
): MatchResult {
  const exactKey = normalizeName(name);
  const exact = officialByKey.get(exactKey);
  if (exact) return { code: exact, method: 'exact', key: exactKey };

  const ruleKey = pemdaKey(name, kindHint);
  if (ruleKey) {
    const viaRule = officialByKey.get(ruleKey);
    if (viaRule) return { code: viaRule, method: 'rule', key: ruleKey };
  }

  // Same name with different dots/spacing, e.g. "Provinsi DI Yogyakarta" = "Provinsi D. I. Yogyakarta".
  const compact = compactKey(ruleKey ?? exactKey);
  const viaCompact = compactIndex(officialByKey).get(compact);
  if (viaCompact) return { code: viaCompact, method: 'rule', key: ruleKey ?? exactKey };

  return { code: null, method: 'unmatched', key: exactKey };
}

/** A normalised key without dots and spaces. Only spelling of punctuation differs; words must match. */
export function compactKey(key: string): string {
  return key.replace(/[.\s]/g, '');
}

const compactCache = new WeakMap<ReadonlyMap<string, string>, Map<string, string>>();
/** compactKey(official key) -> code, leaving out compact keys shared by two different codes. */
function compactIndex(officialByKey: ReadonlyMap<string, string>): Map<string, string> {
  let index = compactCache.get(officialByKey);
  if (!index) {
    index = new Map();
    const ambiguous = new Set<string>();
    for (const [key, code] of officialByKey) {
      const c = compactKey(key);
      if (index.has(c) && index.get(c) !== code) ambiguous.add(c);
      index.set(c, code);
    }
    for (const c of ambiguous) index.delete(c);
    compactCache.set(officialByKey, index);
  }
  return index;
}
