import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 5199;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const QA_DIR = new URL('../.qa/', import.meta.url);
mkdirSync(QA_DIR, { recursive: true });

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

async function waitForServer(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/status`);
      if (res.ok) return;
    } catch {
      /* keep waiting */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not start at ${BASE_URL} within ${timeoutMs}ms`);
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `Horizontal overflow at ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  );
}

// Force local SQLite by clearing DATABASE_URL/POSTGRES_URL inside the QA child process so live Neon is never touched.
const child = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--port', String(PORT), '--hostname', '127.0.0.1'],
  {
    env: { ...process.env, DATABASE_URL: '', POSTGRES_URL: '', DATABASE_URL_UNPOOLED: '', GEMINI_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  }
);
let serverStderr = '';
child.stderr.on('data', (chunk) => { serverStderr += chunk.toString(); });

let browser;
const errors = [];
let pageA, pageB, pageLine;
async function pageAlertDump() {
  const out = {};
  for (const [k, p] of [['A', pageA], ['B', pageB], ['LINE', pageLine]]) {
    if (!p) continue;
    try { out[k] = await p.locator('.global-error, .connection-error, [role="alert"]').allTextContents(); } catch {}
  }
  return out;
}
try {
  await waitForServer();
  const executablePath = findBrowserExecutable();
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  // --- Context A (Host, 390x844) & Context B (Guest, 360x740) ---
  const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ctxB = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const ctxLine = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1 Line/14.2.0',
  });

  pageA = await ctxA.newPage();
  pageB = await ctxB.newPage();
  pageLine = await ctxLine.newPage();

  for (const [tag, p] of [['A', pageA], ['B', pageB], ['LINE', pageLine]]) {
    p.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
    p.on('console', (m) => {
      if (m.type() === 'error') {
        const text = m.text();
        if (!/favicon|Failed to load resource: the server responded with a status of 4\d\d/.test(text)) {
          errors.push(`${tag} console.error: ${text}`);
        }
      }
    });
  }

  // 1. Home page + overflow check + Dialog Escape & focus restore
  await pageA.goto(BASE_URL, { waitUntil: 'networkidle' });
  await assertNoHorizontalOverflow(pageA, 'Home 390x844');
  const rulesBtn = pageA.getByRole('button', { name: 'วิธีเล่น' });
  await rulesBtn.click();
  await pageA.getByRole('dialog').waitFor({ state: 'visible' });
  await pageA.keyboard.press('Escape');
  await pageA.getByRole('dialog').waitFor({ state: 'hidden' });
  const focusedName = await pageA.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  assert.match(focusedName, /วิธีเล่น/, 'Focus should restore to rules button after Escape');

  // 2. Host creates online room (sequential starter so Host plays first reliably)
  await pageA.getByRole('button', { name: /ห้องออนไลน์/ }).click();
  await pageA.getByRole('tab', { name: /สร้างห้องใหม่/ }).click();
  await pageA.locator('#player-name').fill('โฮสต์เอ');
  await pageA.getByRole('button', { name: 'ตามลำดับ' }).click();
  await pageA.getByRole('button', { name: 'สร้างห้องของเรา' }).click();
  const codeStrong = pageA.locator('.room-code-box strong');
  await codeStrong.waitFor({ state: 'visible', timeout: 8000 });
  const roomCode = (await codeStrong.textContent())?.trim() ?? '';
  assert.match(roomCode, /^[A-Z2-9]{6}$/);

  // Toggle QR code and check SVG img + overflow
  await pageA.getByRole('button', { name: /QR Code/ }).click();
  await pageA.locator('.invite-qr-box img').waitFor({ state: 'visible' });
  await assertNoHorizontalOverflow(pageA, 'Lobby+QR 390x844');

  // 3. Guest opens ?room=CODE at 360px and verifies auto-fill + overflow
  await pageB.goto(`${BASE_URL}/?room=${roomCode}`, { waitUntil: 'networkidle' });
  await assertNoHorizontalOverflow(pageB, 'Home invite 360x740');
  assert.equal(await pageB.locator('#room-code').inputValue(), roomCode);
  await pageB.locator('#player-name').fill('เกสต์บี');
  await pageB.getByRole('button', { name: 'เข้าห้องเพื่อน' }).click();
  await pageB.locator('.room-code-box strong').waitFor({ state: 'visible', timeout: 8000 });
  await assertNoHorizontalOverflow(pageB, 'Lobby 360x740');

  // 4. Reload seat reclaim on A
  await pageA.reload({ waitUntil: 'networkidle' });
  assert.equal((await pageA.locator('.room-code-box strong').textContent())?.trim(), roomCode);

  // 5. Start game (manual seed "ทะเล") and verify sync + overflow at 390x844, 360x740, and 390x500 (soft keyboard)
  await pageA.locator('.lobby-player', { hasText: 'เกสต์บี' }).waitFor({ state: 'visible', timeout: 8000 });
  await pageA.getByLabel('ช่วงนี้ให้ผู้เล่นตรวจคำเอง').check();
  await pageA.getByPlaceholder('พิมพ์คำนามตั้งต้น').fill('ทะเล');
  await pageA.getByRole('button', { name: 'เริ่มเชื่อมคำ' }).click();
  await pageA.locator('#next-word').waitFor({ state: 'visible', timeout: 8000 });
  await pageB.locator('#next-word').waitFor({ state: 'visible', timeout: 8000 });
  await assertNoHorizontalOverflow(pageA, 'Play 390x844');
  await assertNoHorizontalOverflow(pageB, 'Play 360x740');

  await pageA.setViewportSize({ width: 390, height: 500 });
  await assertNoHorizontalOverflow(pageA, 'Play 390x500');
  await pageA.screenshot({ path: new URL('play-390x500.png', QA_DIR).pathname.replace(/^\/([A-Z]:)/, '$1') });
  await pageA.setViewportSize({ width: 390, height: 844 });

  // 6. Wait for 3s countdown -> Host submits "ปลา" -> Guest sees "ปลา"
  await pageA.waitForFunction(() => !document.querySelector('#next-word')?.hasAttribute('disabled'), null, { timeout: 6000 });
  await pageA.locator('#next-word').fill('ปลา');
  await pageA.getByRole('button', { name: 'ส่งคำ' }).click();
  await pageB.locator('.halo-word-title', { hasText: 'ปลา' }).waitFor({ state: 'visible', timeout: 6000 });

  // 7. Two-step confirm on Guest surrender (first click arms confirm; second eliminates)
  await pageB.waitForFunction(() => !document.querySelector('#next-word')?.hasAttribute('disabled'), null, { timeout: 6000 });
  const passBtn = pageB.locator('.mobile-inline-pass');
  await passBtn.click();
  assert.match((await passBtn.textContent()) ?? '', /ยืนยัน/);
  await assertNoHorizontalOverflow(pageB, 'Play confirm 360x740');
  await passBtn.click();
  await pageA.locator('.set-summary').waitFor({ state: 'visible', timeout: 6000 });

  // 8. LINE IAB banner + localStorage session backup surviving sessionStorage clear
  await pageLine.goto(`${BASE_URL}/?room=${roomCode}`, { waitUntil: 'networkidle' });
  await pageLine.locator('.line-iab-banner').waitFor({ state: 'visible' });
  await pageLine.locator('.line-iab-banner button').click();
  await pageLine.locator('.line-iab-banner').waitFor({ state: 'hidden' });

  // Create fresh room inside LINE context, wipe sessionStorage, reload -> restored from localStorage backup!
  await pageLine.goto(BASE_URL, { waitUntil: 'networkidle' });
  await pageLine.getByRole('button', { name: /ห้องออนไลน์/ }).click();
  await pageLine.getByRole('tab', { name: /สร้างห้องใหม่/ }).click();
  await pageLine.locator('#player-name').fill('ผู้ใช้ไลน์');
  await pageLine.getByRole('button', { name: 'สร้างห้องของเรา' }).click();
  await pageLine.locator('.room-code-box strong').waitFor({ state: 'visible', timeout: 8000 });
  const lineCode = (await pageLine.locator('.room-code-box strong').textContent())?.trim() ?? '';
  await pageLine.evaluate(() => sessionStorage.clear());
  await pageLine.reload({ waitUntil: 'networkidle' });
  assert.equal((await pageLine.locator('.room-code-box strong').textContent())?.trim(), lineCode, 'LINE localStorage backup must restore seat');

  await ctxA.close();
  await ctxB.close();
  await ctxLine.close();

  assert.equal(errors.length, 0, `Browser errors:\n${errors.join('\n')}`);
  console.log(JSON.stringify({
    result: 'PASS',
    roomCode,
    lineCode,
    viewportsChecked: ['390x844', '360x740', '390x500'],
    checks: ['dialog-escape-focus-restore', 'qr-render', 'invite-autofill', 'reload-reclaim', 'realtime-sync', 'two-step-pass', 'line-iab-banner-and-backup', 'zero-overflow', 'zero-console-errors'],
  }, null, 2));
} catch (err) {
  const errText = await pageAlertDump();
  console.error('E2E_FAILURE_CONTEXT:', { errText, errors, serverStderr: serverStderr.slice(-1000) });
  throw err;
} finally {
  await browser?.close().catch(() => {});
  child.kill('SIGTERM');
}
