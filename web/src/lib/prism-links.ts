import type { ForumEntityType } from '../types/forum';

export interface PrismLinkRef {
  type: ForumEntityType;
  id: string;
  year?: string;
  raw: string;
}

const ENTITY_TYPES = new Set<string>(['instansi', 'tender', 'rup', 'realisasi', 'penyedia']);

function isPrismHost(host: string): boolean {
  const h = host.toLowerCase();
  if (typeof window !== 'undefined' && h === window.location.host.toLowerCase()) return true;
  if (h === 'localhost:3000' || h === '127.0.0.1:3000') return true;
  if (h === 'prism.bohonpiner.site' || h.endsWith('.bohonpiner.site')) return true;
  return false;
}

/**
 * Parse a single URL or path into a PRISM entity reference if it points to one of:
 * /instansi/{code}, /tender/{ocid}, /rup/{kode}, /realisasi/{kode}, /penyedia/{id}.
 * Supports full URLs, legacy hash URLs (#/instansi/D142), and bare paths (/instansi/D142).
 */
export function parsePrismLink(raw: string): PrismLinkRef | null {
  const trimmed = raw.trim().replace(/[),.;:!?]+$/, '');
  if (!trimmed) return null;

  let pathPart = '';
  let searchPart = '';

  if (trimmed.startsWith('/')) {
    const cleaned = trimmed.replace(/^\/#/, '');
    const [p = '', q = ''] = cleaned.split('?');
    pathPart = p;
    searchPart = q;
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (!isPrismHost(url.host)) return null;
      if (url.hash.startsWith('#/')) {
        const [p = '', q = ''] = url.hash.slice(1).split('?');
        pathPart = p;
        searchPart = q;
      } else {
        pathPart = url.pathname;
        searchPart = url.search.replace(/^\?/, '');
      }
    } catch {
      return null;
    }
  } else {
    return null;
  }

  const segments = pathPart.split('/').filter(Boolean);
  const first = segments[0]?.toLowerCase() ?? '';
  if (!ENTITY_TYPES.has(first) || !segments[1]) return null;

  const id = decodeURIComponent(segments.slice(1).join('/')).trim();
  if (!id || id.length > 120) return null;

  const sp = new URLSearchParams(searchPart);
  const yearRaw = sp.get('year') ?? sp.get('tahun') ?? '';
  const year = /^\d{4}$/.test(yearRaw) ? yearRaw : undefined;

  return {
    type: first as ForumEntityType,
    id,
    year,
    raw: trimmed,
  };
}

/** Extract all unique PRISM entity links mentioned in a Markdown/plain text body (max 6). */
export function extractPrismLinks(text: string, max = 6): PrismLinkRef[] {
  const seen = new Set<string>();
  const out: PrismLinkRef[] = [];

  // Match full http(s) URLs or standalone relative paths like /instansi/D142 (not inside /api/forum/images).
  const regex =
    /(?:https?:\/\/[^\s<>()[\]"']+)|(?:(?<=^|[\s(])\/(?:instansi|tender|rup|realisasi|penyedia)\/[^\s<>()[\]"']+)/gi;

  for (const match of text.matchAll(regex)) {
    const candidate = match[0];
    if (!candidate) continue;
    const parsed = parsePrismLink(candidate);
    if (!parsed) continue;
    const key = `${parsed.type}:${parsed.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
    if (out.length >= max) break;
  }
  return out;
}

/** Extract uploaded forum image URLs from a Markdown body (for feed card thumbnails). */
export function extractForumImages(text: string, max = 4): string[] {
  const out: string[] = [];
  const re = /!\[[^\]]*\]\((\/api\/forum\/images\/[0-9a-f-]{36})\)/gi;
  for (const m of text.matchAll(re)) {
    const url = m[1];
    if (url && !out.includes(url)) {
      out.push(url);
      if (out.length >= max) break;
    }
  }
  return out;
}

/** Strip Markdown syntax and image tags into a clean summary for forum feed cards. */
export function stripForumMarkdown(text: string): { preview: string; hasImages: boolean } {
  const images = extractForumImages(text, 1);
  const preview = text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^[#>\-*+]\s+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { preview, hasImages: images.length > 0 };
}
