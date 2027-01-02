import { expect, test } from '@playwright/test';

const HUB_URL = 'http://127.0.0.1:4183';
const STUDIO_URL = 'http://127.0.0.1:4184';

/**
 * Stub remote HF Space / Supabase AND local Vite-proxied /api & /health calls so
 * Playwright E2E smoke tests run deterministically in offline/CI environments
 * without hitting a sleeping remote Space or an unstarted local backend on :8000.
 */
async function mockExternalApis(page) {
  await page.route(
    (url) => {
      const host = url.hostname;
      return (
        host.endsWith('.hf.space') ||
        host.endsWith('.supabase.co') ||
        url.pathname === '/health' ||
        url.pathname.startsWith('/api/')
      );
    },
    async (route) => {
      const url = new URL(route.request().url());

      if (url.hostname.endsWith('.supabase.co')) {
        if (url.pathname.startsWith('/rest/v1/')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([]),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({}),
        });
      }

      if (url.pathname === '/health') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'ok' }),
        });
      }
      if (url.pathname.includes('/api/cover-trends-stats')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'ok', genres: ['k-pop', 'pop', 'hip-hop'] }),
        });
      }
      if (url.pathname.includes('/api/hub/daily-quiz')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'ok', quiz: null }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'ok', presets: [], posts: [] }),
      });
    },
  );
}

function attachRuntimeErrorCollector(page) {
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err?.message || String(err)}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

async function assertNoErrorBoundary(page) {
  const bodyText = await page.locator('body').innerText();
  expect(bodyText.length).toBeGreaterThan(20);
  expect(bodyText).not.toContain('문제가 발생했습니다');
  expect(bodyText).not.toContain('화면 표시 중 예상치 못한 오류');
}

test.describe('KKIRI 4-Layer Smoke Robot (Hub + Standalone)', () => {
  test('Flow 1: Home loads, Before/After A/B toggles, and Creative artwork showcase renders', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page);
    await mockExternalApis(page);

    await page.goto(HUB_URL, { waitUntil: 'networkidle' });
    await expect(page).toHaveTitle(/KKIRI the plug/);
    await assertNoErrorBoundary(page);

    // Before / After interactive tab toggle on Hero A/B demo card
    const beforeTab = page.getByRole('tab', { name: /Before/i }).first();
    const afterTab = page.getByRole('tab', { name: /After/i }).first();
    await expect(beforeTab).toBeVisible();
    await expect(afterTab).toBeVisible();

    await beforeTab.click();
    await expect(beforeTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(/-12\.6 LUFS/).first()).toBeVisible();

    await afterTab.click();
    await expect(afterTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(/-10\.1 LUFS/).first()).toBeVisible();

    // Creative showcase replaced the live chart: 4-tool strip + fanned AI artwork samples
    await expect(
      page.getByText(/크리에이티브 · 발매 기획 스튜디오|Creative · Release Planning Studio/).first(),
    ).toBeVisible();
    await expect(
      page.getByText(/AI 아트워크 화풍 샘플|Sample AI Artwork Styles/).first(),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /AI 아트워크 만들기|artwork/i }).first(),
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Flow 2: All 6 Hub tabs navigate and render cleanly without runtime errors', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page);
    await mockExternalApis(page);

    const routes = ['/', '/studio', '/creative', '/release', '/community', '/mypage'];
    for (const r of routes) {
      await page.goto(`${HUB_URL}${r}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(400);
      await assertNoErrorBoundary(page);
    }

    expect(errors).toEqual([]);
  });

  test('Flow 3: KR <-> EN language toggle switches copy cleanly', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page);
    await mockExternalApis(page);

    await page.goto(HUB_URL, { waitUntil: 'networkidle' });
    const enBtn = page.getByRole('button', { name: 'EN', exact: true });
    await expect(enBtn).toBeVisible();
    await enBtn.click();
    await expect(page.getByText('Analyze My Track Free').first()).toBeVisible();

    const krBtn = page.getByRole('button', { name: 'KR', exact: true });
    await krBtn.click();
    await expect(page.getByText('내 곡 무료로 분석하기').first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Flow 4: Release tab renders optimized folderkkiri.webp mascot and drop controls', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page);
    await mockExternalApis(page);

    await page.goto(`${HUB_URL}/release`, { waitUntil: 'networkidle' });
    await assertNoErrorBoundary(page);

    const mascot = page.locator('img[src*="folderkkiri.webp"]').first();
    await expect(mascot).toBeVisible();
    const naturalWidth = await mascot.evaluate((el) => el.naturalWidth);
    expect(naturalWidth).toBeGreaterThan(0);

    await expect(page.getByText(/폴더나 파일을 여기에|Drop folders or files here/i).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Flow 5: Public SEO, TWA, sample report JSON, and mascot assets return HTTP 200', async ({ request }) => {
    const endpoints = [
      '/robots.txt',
      '/sitemap.xml',
      '/.well-known/assetlinks.json',
      '/assets/folderkkiri.webp',
      '/data/sample-theme-report.json',
    ];
    for (const ep of endpoints) {
      const res = await request.get(`${HUB_URL}${ep}`);
      expect(res.status(), `Unexpected HTTP status for ${ep}`).toBe(200);
      const body = await res.body();
      expect(body.byteLength, `Empty response for ${ep}`).toBeGreaterThan(0);
    }
  });

  test('Flow 6: Standalone Studio build (VITE_APP_MODE=studio) loads 4-tab console cleanly', async ({ page }) => {
    const errors = attachRuntimeErrorCollector(page);
    await mockExternalApis(page);

    await page.goto(STUDIO_URL, { waitUntil: 'networkidle' });
    await expect(page).toHaveTitle(/KKIRI AI Sound Producer/);
    await assertNoErrorBoundary(page);

    // Core 4 Standalone Studio tabs must be rendered (supports both KO & headless EN locale)
    await expect(page.getByRole('button', { name: /곡.*분석|Track Scan|Single Track/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /사운드 보정|AI Sound Polish/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /마스터링|AI Master/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /작사.*라임|라임.*체커|Lyrics & Rhyme|Rhyme Checker/i }).first()).toBeVisible();

    expect(errors).toEqual([]);
  });
});
