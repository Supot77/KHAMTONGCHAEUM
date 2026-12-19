import { timingSafeEqual } from 'node:crypto';
import { roomStore } from '@/lib/storage';
import { json } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return json({ error: 'CRON_SECRET is not configured' }, 503);
  }
  const provided = request.headers.get('authorization') ?? '';
  if (!secretsMatch(provided, `Bearer ${expected}`)) {
    return json({ error: 'Unauthorized' }, 401);
  }
  const now = Date.now();
  const store = await roomStore();
  const deletedRooms = await store.pruneExpired(now);
  const deletedLimits = (await store.pruneLimits?.(now)) ?? 0;
  return json({ ok: true, deletedRooms, deletedLimits });
}
