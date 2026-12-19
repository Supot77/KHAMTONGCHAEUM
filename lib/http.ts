import { RoomUnavailableError } from './room-lifecycle.ts';
import type { Command } from './rooms.ts';

export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly retryAfter?: number;
  constructor(status: number, message: string, code?: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export const json = (value: unknown, status = 200, extraHeaders?: HeadersInit) =>
  Response.json(value, {
    status,
    headers: { ...BASE_HEADERS, ...extraHeaders },
  });

export const notModified = (etag: string) =>
  new Response(null, {
    status: 304,
    headers: { ...BASE_HEADERS, ETag: etag },
  });

const textEncoder = new TextEncoder();

export async function body(request: Request): Promise<Command> {
  const origin = request.headers.get('Origin');
  if (origin) {
    const reqUrl = new URL(request.url);
    const allowedOrigins = new Set<string>([reqUrl.origin]);
    const hostHeader = request.headers.get('x-forwarded-host')?.split(',')[0].trim() || request.headers.get('host')?.trim();
    const protoHeader = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() || reqUrl.protocol.replace(':', '');
    if (hostHeader && (protoHeader === 'http' || protoHeader === 'https')) {
      allowedOrigins.add(`${protoHeader}://${hostHeader}`);
    }
    if (!allowedOrigins.has(origin)) {
      throw new HttpError(403, 'คำขอต้องมาจากเว็บเกมนี้', 'INVALID_ORIGIN');
    }
  }
  if (!request.headers.get('Content-Type')?.includes('application/json')) {
    throw new HttpError(415, 'รูปแบบคำขอไม่ถูกต้อง', 'INVALID_CONTENT_TYPE');
  }
  const text = await request.text();
  if (textEncoder.encode(text).length > 16000) {
    throw new HttpError(413, 'คำขอยาวเกินไป', 'PAYLOAD_TOO_LARGE');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'รูปแบบข้อมูลไม่ถูกต้อง', 'INVALID_JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'คำขอไม่ถูกต้อง', 'INVALID_BODY');
  }
  return parsed as Command;
}

export async function clientIpHash(request: Request): Promise<string | null> {
  const forwarded = request.headers.get('x-forwarded-for');
  const raw = (forwarded ? forwarded.split(',')[0] : request.headers.get('x-real-ip'))?.trim();
  if (!raw) return null;
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(`khamtongchaeum-ip:${raw}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function errorResponse(error: unknown) {
  if (error instanceof RoomUnavailableError) {
    return json({ error: error.message, code: 'ROOM_UNAVAILABLE' }, 410);
  }
  if (error instanceof HttpError) {
    const extra: Record<string, string> = {};
    if (error.retryAfter !== undefined) extra['Retry-After'] = String(Math.max(1, Math.ceil(error.retryAfter)));
    return json({ error: error.message, ...(error.code ? { code: error.code } : {}) }, error.status, extra);
  }
  const message = error instanceof Error ? error.message : 'เกิดข้อผิดพลาด กรุณาลองใหม่';
  const internal = /D1_|SQLITE|no such table|binding|stack|fetch failed|ECONNRESET|connection terminated/i.test(message);
  return json(
    {
      error: internal ? 'ฐานข้อมูลยังไม่พร้อม กรุณาตรวจการตั้งค่าและ migration' : message,
      ...(internal ? { code: 'DB_UNAVAILABLE' } : {}),
    },
    internal ? 503 : 400
  );
}
