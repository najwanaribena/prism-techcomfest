// Polite HTTP client for source servers: fixed User-Agent, timeout, minimum delay per host,
// and optional archiving of the raw response for provenance.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '../config.ts';

const lastRequestAt = new Map<string, number>();
const hostQueue = new Map<string, Promise<void>>();

/**
 * Serialises requests per host and keeps at least SOURCE_DELAY_MS between their starts, even when
 * several API requests ask for on-demand data at the same moment.
 */
function waitForHost(url: string): Promise<void> {
  const host = new URL(url).host;
  const turn = (hostQueue.get(host) ?? Promise.resolve()).then(async () => {
    const wait = (lastRequestAt.get(host) ?? 0) + config.sourceDelayMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt.set(host, Date.now());
  });
  hostQueue.set(host, turn.catch(() => {}));
  return turn;
}

export interface FetchOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export async function politeFetch(url: string, opts: FetchOptions = {}): Promise<Response> {
  await waitForHost(url);
  const res = await fetch(url, {
    headers: { 'User-Agent': config.userAgent, ...opts.headers },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
  });
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  return res;
}

export interface Archived {
  bytes: Buffer;
  sha256: string;
  /** Path relative to RAW_DATA_DIR. */
  path: string;
}

/** Download a resource and keep an exact copy under RAW_DATA_DIR/<relPath>. */
export async function fetchAndArchive(url: string, relPath: string, opts: FetchOptions = {}): Promise<Archived> {
  const res = await politeFetch(url, opts);
  const bytes = Buffer.from(await res.arrayBuffer());
  const full = join(config.rawDataDir, relPath);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), path: relPath };
}

/**
 * Stream a (possibly large) download to RAW_DATA_DIR/<relPath> while hashing it, without holding
 * it in memory. Writes to a .part file first so a failed download never looks complete.
 */
export async function downloadToFile(url: string, relPath: string, opts: FetchOptions = {}): Promise<Omit<Archived, 'bytes'> & { size: number; fullPath: string }> {
  const res = await politeFetch(url, { timeoutMs: 15 * 60_000, ...opts });
  if (!res.body) throw new Error(`GET ${url} returned no body`);
  const fullPath = join(config.rawDataDir, relPath);
  await mkdir(dirname(fullPath), { recursive: true });
  const hash = createHash('sha256');
  let size = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      hash.update(chunk);
      size += chunk.length;
      cb(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body as never), counter, createWriteStream(`${fullPath}.part`));
  await rename(`${fullPath}.part`, fullPath);
  return { path: relPath, fullPath, sha256: hash.digest('hex'), size };
}

/** Timestamp safe for file names, e.g. 2026-12-17T10-19-56Z. */
export function stamp(d = new Date()): string {
  return d.toISOString().replace(/\.\d+Z$/, 'Z').replaceAll(':', '-');
}
