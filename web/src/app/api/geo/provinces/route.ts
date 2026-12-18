import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

const GEOJSON_URLS = [
  'https://raw.githubusercontent.com/denyherianto/indonesia-geojson-topojson-maps-with-38-provinces/main/GeoJSON/indonesia-38-provinces.geojson',
  'https://raw.githubusercontent.com/denyherianto/indonesia-geojson-topojson-maps-with-38-provinces/main/indonesia-38-provinces.geojson',
];

let cachedGeoJson: string | null = null;

async function loadGeoJson(): Promise<string> {
  if (cachedGeoJson) return cachedGeoJson;

  // Cek file lokal di public/geo jika tersedia
  try {
    const localPath = path.join(process.cwd(), 'public', 'geo', 'indonesia-38-provinces.geojson');
    const content = await readFile(localPath, 'utf8');
    if (content.trim().startsWith('{')) {
      cachedGeoJson = content;
      return content;
    }
  } catch {
    // lanjut fetch dari GitHub MIT repo
  }

  let lastError: unknown = null;
  for (const url of GEOJSON_URLS) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        next: { revalidate: 86400 },
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (text.trim().startsWith('{')) {
        cachedGeoJson = text;
        return text;
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError ?? new Error('Gagal mengunduh batas wilayah 38 provinsi Indonesia.');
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
      { status: 502 }
    );
  }
}
