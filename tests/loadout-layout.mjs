import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { crafts } from '../js/crafts.js';

const browser = await chromium.launch();
const origin = 'https://profile.test';
const failures = [];

async function check(width, height, touch = false) {
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: touch, isMobile: touch,
  });
  page.on('pageerror', error => failures.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.endsWith('.mp4')) return route.abort();
    if (url.pathname === '/api/steam') return route.fulfill({ json: { hours: 3682, items: null } });
    if (url.pathname === '/api/visitors') return route.fulfill({ json: { total: 260, live: 3 } });
    const path = url.pathname.includes('.') ? url.pathname : (url.pathname === '/' ? '/index' : url.pathname) + '.html';
    return route.fulfill({ path: fileURLToPath(new URL('..' + path, import.meta.url)) });
  });

  if (touch) {
    await page.goto(origin);
    await page.locator('.nav-toggle').tap();
    await page.locator('.nav-link[href="/loadout"]').tap();
  } else {
    await page.goto(origin + '/loadout');
  }
  const next = page.locator('[data-step="1"]');
  const strip = page.locator('.craft-strip');
  await strip.locator('button').first().waitFor();
  // Simulate a wide font and a full set of attachments, including while media loads.
  await page.addStyleTag({ content: '.craft-name { font-family: Verdana, sans-serif; }' });
  const first = await next.boundingBox();
  assert.equal(await page.locator('.story, .years').count(), 0);
  const controlNames = await page.locator('.collection button:visible').evaluateAll(buttons =>
    buttons.map(button => button.getAttribute('aria-label') || button.innerText.trim()));
  assert.ok(controlNames.every(Boolean));
  assert.equal(new Set(controlNames).size, controlNames.length, 'Give same-finish crafts distinct names');
  const x = first.x + first.width / 2;
  const y = first.y + first.height / 2;
  const stage = await page.locator('.craft').boundingBox();
  for (let i = 1; i <= crafts.length * 2; i++) {
    // A locator click would track a drifting control and miss the original regression.
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    const active = await strip.locator('[aria-pressed=true]').getAttribute('data-slug');
    const item = crafts[i % crafts.length];
    assert.equal(active, item.slug, 'Missed click at ' + width + 'px');
    assert.equal(await page.locator('.acquired time').getAttribute('datetime'), item.acquired || item.recorded || null);
    if (item.recorded) assert.equal(await page.locator('.acquired dt').innerText().then(s => s.toLowerCase()), 'in inventory by');
    assert.deepEqual(await next.boundingBox(), first, 'Next button moved at ' + width + 'px');
    assert.deepEqual(await page.locator('.craft').boundingBox(), stage, 'Viewer moved for ' + active + ' at ' + width + 'px');
  }
  await page.locator('[data-side=back]').click();
  assert.ok(await page.locator('.craft-image.back').isVisible());
  await strip.locator('[data-slug=glock]').click();
  const picture = page.locator('.craft-image.back[data-renderer="skinhub"] img');
  assert.match(await picture.getAttribute('src'), /glock-back-v6\.webp$/);
  assert.match(await strip.locator('[data-slug=glock] img').getAttribute('src'), /glock-front-v6\.webp$/);
  assert.match(await page.locator('.craft-details img').getAttribute('src'), /12101-v6\.webp$/);
  const trigger = page.getByRole('button', { name: 'Open full-size render', exact: true });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Both sides of the craft' });
  const views = dialog.locator('.render-sheet .full-frame > img');
  assert.equal(await views.count(), 2);
  assert.equal(await views.last().getAttribute('src'), await picture.getAttribute('src'));
  assert.match(await dialog.locator('figcaption').textContent(), /Semi-Precious.*#12101/);
  await dialog.locator('img').evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
  await page.keyboard.press('Escape');
  assert.ok(await trigger.evaluate(button => button === document.activeElement));
  await page.getByRole('button', { name: 'Open full-size render of both sides' }).press('Space');
  await dialog.getByRole('button', { name: 'Close full render' }).click();
  assert.ok(await dialog.isHidden());
  await next.click();
  assert.ok(await page.locator('.craft-image[data-renderer="skinhub"]').isVisible());
  assert.equal(await strip.locator('img[src$=".jpg"]').count(), 0);
  await strip.locator('[data-slug=nuclear-garden]').click();
  assert.match(await picture.getAttribute('src'), /nuclear-garden-back-v7\.webp$/);
  await trigger.click();
  assert.equal(await views.count(), 2);
  assert.equal(await dialog.locator('.render-accessory').count(), 0);
  await page.keyboard.press('Escape');
  for (const slug of ['containment', 'moss-quartz']) {
    await strip.locator('[data-slug=' + slug + ']').click();
    const slab = page.locator('.craft-image.back[data-renderer="inspekt"] img');
    assert.ok((await slab.getAttribute('src')).endsWith(slug + '-back-v6.png'));
    const detail = page.locator('.craft-details .accessory-detail img');
    assert.ok((await detail.getAttribute('src')).endsWith(slug + '-front-v6.png'));
    await detail.evaluate(img => img.decode());
    await trigger.click();
    assert.ok(await dialog.locator('.accessory-detail').isVisible());
    assert.equal(await dialog.locator('figcaption').textContent(), await page.locator('.craft-details li:has(.accessory-detail)').textContent());
    await page.keyboard.press('Escape');
  }
  await page.locator('.expand-grid').click();
  assert.equal(await strip.locator('button').count(), crafts.length);
  for (const team of ['ct', 't', 'all']) {
    await page.locator('[data-team=' + team + ']').click();
    const expected = crafts.filter(c => team === 'all' || c.team === team || c.team === 'both');
    assert.equal(await strip.locator('button').count(), expected.length);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await page.goto(origin + '/');
  await page.locator('.stat-item').first().waitFor();
  assert.equal(await page.locator('.loadout-link').count(), 0);
  if (width >= 1000) {
    await page.locator('.hero-affiliate-card').first().waitFor();
    await page.evaluate(() => Promise.all(document.getAnimations()
      .filter(animation => animation.animationName === 'fadeInUp')
      .map(animation => animation.finished)));
    const left = await page.locator('.hero-left').boundingBox();
    const right = await page.locator('.hero-right').boundingBox();
    assert.equal(left.y, right.y);
    assert.equal(left.height, right.height);
    assert.ok(right.y + right.height <= height, 'Settings below fold at ' + width + 'px');
  }
  await page.close();
  console.log('Passed at ' + width + ' × ' + height);
}

try {
  await check(1920, 891);
  await check(1366, 768);
  await check(1024, 768);
  await check(390, 844, true);
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
