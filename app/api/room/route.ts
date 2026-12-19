import { roomService } from '@/lib/storage';
import { RateLimitError } from '@/lib/rooms';
import { body, clientIpHash, errorResponse, HttpError, json, notModified } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const input = await body(request);
    const ipHash = input.action === 'create' ? await clientIpHash(request) : null;
    const ifNoneMatch = request.headers.get('if-none-match');
    const result = await (await roomService()).commandWithMeta(input, {
      ipHash,
      ifNoneMatch,
      enforceRateLimit: true,
    });
    if (result.notModified) return notModified(result.etag);
    return json(result.game, 200, result.etag ? { ETag: result.etag } : undefined);
  } catch (error) {
    if (error instanceof RateLimitError) {
      return errorResponse(new HttpError(429, error.message, 'RATE_LIMITED', error.retryAfter));
    }
    return errorResponse(error);
  }
}
