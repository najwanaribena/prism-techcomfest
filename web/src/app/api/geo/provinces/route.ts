import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

// Batas 38 provinsi disimpan lokal (public/geo) supaya halaman peta tidak bergantung pada sumber
// eksternal saat runtime. Sumber: denyherianto/indonesia-geojson-topojson-maps-with-38-provinces,
// file GeoJSON/indonesia-38-provinces.geojson, lisensi data CC BY 4.0 (diunduh 18 Des 2026, tanpa perubahan).
const GEOJSON_PATH = path.join(process.cwd(), 'public', 'geo', 'indonesia-38-provinces.geojson');

let cachedGeoJson: string | null = null;

async function loadGeoJson(): Promise<string> {
  cachedGeoJson ??= await readFile(GEOJSON_PATH, 'utf8');
  return cachedGeoJson;
}

export async function GET(): Promise<NextResponse> {
  try {
    const geojson = await loadGeoJson();
    return new NextResponse(geojson, {
      status: 200,
      headers: {
        'Content-Type': 'application/geo+json; charset=utf-8',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=86400',
      },
    });
  } catch (err) {
    console.error('[geo/provinces error]', err);
    return NextResponse.json(
      {
        error: {
          code: 'geo_unavailable',
          message: 'Data batas wilayah provinsi tidak dapat dimuat saat ini.',
        },
      },
      { status: 500 }
    );
  }
}
