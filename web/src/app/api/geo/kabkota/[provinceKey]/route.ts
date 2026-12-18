import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

// Batas 514 kabupaten/kota di 38 provinsi dipecah per provinsi (public/geo/kabkota/<province_key>.geojson)
// supaya peta nasional tetap ringan dan batas kab/kota hanya dimuat saat pengguna membuka satu provinsi.
// Sumber: Badan Informasi Geospasial (BIG) Edisi 2026 Semester 1 via dmxsan/indonesia-admin-boundaries
// (batas indikatif, disederhanakan untuk tampilan peta web).
const KABKOTA_DIR = path.join(process.cwd(), 'public', 'geo', 'kabkota');
const KEY_RE = /^[a-z0-9]{2,40}$/;

const cache = new Map<string, string>();

export async function GET(
  _req: Request,
  context: { params: Promise<{ provinceKey: string }> }
): Promise<NextResponse> {
  const { provinceKey } = await context.params;
  const key = provinceKey.trim().toLowerCase();

  if (!KEY_RE.test(key)) {
    return NextResponse.json(
      { error: { code: 'invalid_province_key', message: 'Kunci provinsi tidak valid.' } },
      { status: 400 }
    );
  }

  try {
    let geojson = cache.get(key);
    if (!geojson) {
      geojson = await readFile(path.join(KABKOTA_DIR, `${key}.geojson`), 'utf8');
      cache.set(key, geojson);
    }
    return new NextResponse(geojson, {
      status: 200,
      headers: {
        'Content-Type': 'application/geo+json; charset=utf-8',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=86400',
      },
    });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return NextResponse.json(
        { error: { code: 'not_found', message: 'Batas kab/kota untuk provinsi ini tidak ditemukan.' } },
        { status: 404 }
      );
    }
    console.error('[geo/kabkota error]', err);
    return NextResponse.json(
      { error: { code: 'geo_unavailable', message: 'Data batas kab/kota tidak dapat dimuat saat ini.' } },
      { status: 500 }
    );
  }
}
