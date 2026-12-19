import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// Use a nested mount so root-relative URLs and CSS asset paths are exercised.
const server = await preview({ base: '/play/', preview: { host: '127.0.0.1' } });
let browser;
try {
  const url = server.resolvedUrls.local[0];
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 800 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => {
    if (r.status() === 304) return;
    if (!r.ok() || (r.request().resourceType() === 'image' && !r.headers()['content-type']?.startsWith('image/'))) {
      errors.push(r.status() + ' ' + r.url());
    }
  });
  await page.goto(url);
  await page.locator('.valley').waitFor();
  await page.getByText('New Campaign', { exact: true }).click();
  await page.locator('.tome').filter({ hasText: '1650' }).first().click();
  await page.locator('.shield-card').last().scrollIntoViewIfNeeded();
  for (const year of [1650, 2950]) {
    await page.goto(url + '?scenario=' + year + '&nation=n01&seed=42');
    await page.locator('.ready-meter i').first().waitFor();
    await page.locator('.pc-logo').first().waitFor();
    for (const selector of ['.cycle-portrait img', '.settlement img', '.pc-logo']) {
      const img = page.locator(selector).first();
      await img.evaluate(el => el.decode());
      assert.match(await img.getAttribute('src'), /^data:image\//);
    }
    await page.waitForLoadState('networkidle');
    assert.ok(await page.locator('.topbar').innerText().then(text => text.includes(String(year))));
    await page.locator('.inspect-location').click();
    await page.locator('.return-character').click();
  }
  assert.deepEqual(errors, []);
  console.log('Production title, setup and both campaigns passed');
} finally {
  await browser?.close();
  await server.close();
}
