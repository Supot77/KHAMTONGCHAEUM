import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createSqlStore } from '../lib/sql-store.ts';
import { RoomService, buildEtag, RateLimitError } from '../lib/rooms.ts';
import { ENGINE_VERSION } from '../lib/game.ts';
import {
  HOST_OFFLINE_MS,
  ROOM_IDLE_MS,
  CREATE_LIMIT_MAX,
  CREATE_LIMIT_WINDOW_MS,
  RoomUnavailableError,
} from '../lib/room-lifecycle.ts';
import { body, errorResponse, HttpError } from '../lib/http.ts';

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8'));
  let now = 10_000;
  const store = createSqlStore(
    async (q, p) => db.prepare(q).all(...p),
    () => now
  );
  const service = new RoomService(
    store,
    { configured: false, model: 'test' },
    () => now
  );
  const tokens = Array.from({ length: 4 }, () => crypto.randomUUID() + crypto.randomUUID());
  return {
    db,
    store,
    service,
    tokens,
    now: () => now,
    advance: (ms) => { now += ms; },
    time: (v) => { now = v; },
    cmd: (i, action, extra = {}, code) =>
      service.command({
        code,
        token: tokens[i],
        action,
        commandId: crypto.randomUUID(),
        ...extra,
      }),
  };
}

test('ETag 304 fast-path avoids reading rooms.data when unchanged and settles on deadline', async () => {
  const f = fixture();
  const created = await f.cmd(0, 'create', { mode: 'online', name: 'เอ', seconds: 30 });
  const code = created.code;
  await f.cmd(1, 'join', { name: 'บี' }, code);
  const start = await f.cmd(0, 'start', { manual: true, text: 'ทะเล' }, code);
  const etag0 = buildEtag(start.revision, start.youId);
  assert.equal(start.engineVersion, ENGINE_VERSION);

  let dataReads = 0;
  const origRead = f.store.read;
  f.store.read = async (...args) => {
    dataReads++;
    return origRead.apply(f.store, args);
  };

  // Matching ETag before deadline -> 304 with zero full rooms.data reads
  const unchanged = await f.service.commandWithMeta(
    { action: 'read', code, token: f.tokens[0] },
    { ifNoneMatch: etag0 }
  );
  assert.equal(unchanged.notModified, true);
  assert.equal(unchanged.etag, etag0);
  assert.equal(dataReads, 0);

  // Invalid token cannot obtain 304
  const bad = await assert.rejects(() =>
    f.service.commandWithMeta(
      { action: 'read', code, token: f.tokens[3] },
      { ifNoneMatch: etag0 }
    )
  , RoomUnavailableError);
  assert.equal(bad, undefined);

  // Past turn deadline + grace -> 200 with settled timeout
  f.advance(34_000);
  const settled = await f.service.commandWithMeta(
    { action: 'read', code, token: f.tokens[0] },
    { ifNoneMatch: etag0 }
  );
  assert.equal(settled.notModified, false);
  assert.equal(settled.game.status, 'ended');
  assert.ok(dataReads > 0);
  f.db.close();
});

test('offline host automatically transfers ownership only when another seat is online', async () => {
  const f = fixture();
  const created = await f.cmd(0, 'create', { mode: 'online', name: 'โฮสต์', seconds: 30 });
  const code = created.code;
  await f.cmd(1, 'join', { name: 'เพื่อน' }, code);

  // Guest keeps heartbeating while host stays silent past HOST_OFFLINE_MS
  f.advance(HOST_OFFLINE_MS + 1000);
  const after = await f.service.command({
    action: 'heartbeat',
    code,
    token: f.tokens[1],
  });
  assert.equal(after.isHost, true);
  assert.equal(after.hostId, after.youId);
  assert.match(after.notice ?? '', /โอนสิทธิ์/);

  // Matching ETag before handover doesn't block handover either
  f.advance(HOST_OFFLINE_MS + 1000);
  const etagBefore = buildEtag(after.revision, created.youId);
  const origHostView = await f.service.commandWithMeta(
    { action: 'heartbeat', code, token: f.tokens[0] },
    { ifNoneMatch: etagBefore }
  );
  assert.equal(origHostView.notModified, false);
  assert.equal(origHostView.game.isHost, true);
  f.db.close();
});

test('lobby kick removes guest seat and revokes token immediately', async () => {
  const f = fixture();
  const created = await f.cmd(0, 'create', { mode: 'online', name: 'โฮสต์' });
  const code = created.code;
  const joined = await f.cmd(1, 'join', { name: 'เกสต์' }, code);
  const guestId = joined.youId;

  // Non-host cannot kick
  await assert.rejects(() => f.cmd(1, 'kick', { targetId: created.youId }, code), /เจ้าของห้อง/);
  // Host cannot kick self
  await assert.rejects(() => f.cmd(0, 'kick', { targetId: created.youId }, code), /เจ้าของห้อง/);

  const afterKick = await f.cmd(0, 'kick', { targetId: guestId }, code);
  assert.equal(afterKick.players.length, 1);
  assert.equal(JSON.stringify(afterKick).includes('tokenHash'), false);
  await assert.rejects(() => f.cmd(1, 'read', {}, code), RoomUnavailableError);
  f.db.close();
});

test('unanimous online abandon vote resets stuck round to lobby with no winner', async () => {
  const f = fixture();
  const created = await f.cmd(0, 'create', { mode: 'online', name: 'เอ', seconds: 0 });
  const code = created.code;
  await f.cmd(1, 'join', { name: 'บี' }, code);
  await f.cmd(2, 'join', { name: 'ซี' }, code);
  await f.cmd(0, 'start', { manual: true, text: 'ทะเล' }, code);

  // First two votes do not abandon yet
  let r = await f.cmd(0, 'abandon', { vote: true }, code);
  assert.equal(r.status, 'playing');
  assert.equal(r.abandonVotes.length, 1);

  // Retract works
  r = await f.cmd(0, 'abandon', { vote: false }, code);
  assert.equal(r.abandonVotes.length, 0);

  await f.cmd(0, 'abandon', { vote: true }, code);
  await f.cmd(1, 'abandon', { vote: true }, code);
  // Third vote completes unanimity -> lobby
  r = await f.cmd(2, 'abandon', { vote: true }, code);
  assert.equal(r.status, 'lobby');
  assert.deepEqual(r.abandonVotes, []);
  assert.match(r.notice ?? '', /โหวตยุติ/);
  f.db.close();
});

test('atomic IP create rate limit and HTTP error statuses', async () => {
  const f = fixture();
  const ipHash = 'abc123iphash';
  for (let i = 0; i < CREATE_LIMIT_MAX; i++) {
    await f.service.command(
      { action: 'create', mode: 'shared', names: ['เอ', 'บี'], token: f.tokens[0], commandId: crypto.randomUUID() },
      { ipHash }
    );
  }
  await assert.rejects(
    () =>
      f.service.command(
        { action: 'create', mode: 'shared', names: ['เอ', 'บี'], token: f.tokens[0], commandId: crypto.randomUUID() },
        { ipHash }
      ),
    RateLimitError
  );
  // Window reset permits creating again and prunes expired limits
  f.advance(CREATE_LIMIT_WINDOW_MS + 1);
  assert.equal(await f.store.pruneLimits(f.now()), 1);

  // Check http.ts Origin 403, oversized UTF-8 413, bad JSON 400, internal 503
  const crossOrigin = new Request('https://game.example/api/room', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ action: 'read' }),
  });
  await assert.rejects(() => body(crossOrigin), (e) => e instanceof HttpError && e.status === 403);

  const thaiHuge = 'ก'.repeat(6000); // 6,000 chars = 18,000 UTF-8 bytes > 16,000 byte limit
  const hugeReq = new Request('https://game.example/api/room', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: thaiHuge }),
  });
  await assert.rejects(() => body(hugeReq), (e) => e instanceof HttpError && e.status === 413);

  const badJson = new Request('https://game.example/api/room', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{oops',
  });
  await assert.rejects(() => body(badJson), (e) => e instanceof HttpError && e.status === 400);

  const connErr = errorResponse(new Error('read ECONNRESET'));
  assert.equal(connErr.status, 503);

  // Batched prune also cleans orphan presence/meta rows
  f.advance(ROOM_IDLE_MS + 1);
  assert.ok((await f.store.pruneExpired(f.now())) >= CREATE_LIMIT_MAX);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM room_presence').get().n, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM room_meta').get().n, 0);
  f.db.close();
});
