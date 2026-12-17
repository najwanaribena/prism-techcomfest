import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { DatabaseUnavailableError } from './db';

export function jsonOk<T>(body: T, status = 200): NextResponse {
  return NextResponse.json(body, { status });
}

export function jsonError(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof DatabaseUnavailableError) {
    return jsonError(503, 'db_not_configured', err.message);
  }
  if (err instanceof ZodError) {
    const first = err.errors[0];
    return jsonError(400, 'invalid_request', first?.message ?? 'Data permintaan tidak valid.');
  }
  if (err instanceof SyntaxError) {
    return jsonError(400, 'invalid_request', 'Body JSON tidak valid.');
  }

  const pgErr = err as { code?: string };
  if (pgErr?.code === '23505') {
    return jsonError(409, 'conflict', 'Data yang sama sudah terdaftar.');
  }
  if (pgErr?.code === '22P02') {
    return jsonError(400, 'invalid_request', 'Format ID tidak valid.');
  }

  console.error('[prism-web api error]', err);
  return jsonError(500, 'internal_error', 'Terjadi kesalahan pada server.');
}
