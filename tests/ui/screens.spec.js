'use strict';

const { test, expect, check, tooWide, go, openDemo, start, restore, lastDays } = require('./page.js');

const TABS = ['today', 'month', 'stats', 'list', 'settings'];
const STATS = ['overview', 'numbers', 'impacts', 'symptoms', 'notes'];

test('Main screens, with two months of days', async ({ page }) => {
  test.slow();
  await openDemo(page);
  for (const tab of ['today', 'month', 'list', 'settings']) {
    await go(page, tab);
    await check(page, tab);
  }
});

test('Statistics screens, with two months of days', async ({ page }) => {
  test.slow();
  await openDemo(page);
  await go(page, 'stats');
  for (const part of STATS) {
    await page.locator('[data-subtab=' + part + ']').click();
    await check(page, 'stats ' + part);
    for (const more of await page.locator('[data-action=toggle-more][aria-expanded=false]').all()) if (await more.isVisible()) await more.click().catch(() => {});
    await check(page, 'stats ' + part + ', all open');
  }
});

test('Every screen, before the first day, in Italian', async ({ page }) => {
  test.slow();
  await start(page);
  await go(page, 'settings');
  await page.locator('#pref-language').selectOption('it');
  await expect(page.getByRole('heading', { name: 'Impostazioni' })).toBeVisible();
  for (const tab of TABS) {
    await go(page, tab);
    await check(page, tab);
  }
  await go(page, 'stats');
  for (const part of STATS) {
    const button = page.locator('[data-subtab=' + part + ']');
    if (await button.count()) await button.click();
    await check(page, 'stats ' + part);
  }
});

test('Every period and every choice of the statistics can be shown', async ({ page }) => {
  await openDemo(page);
  const period = page.locator('#stats-period-select');
  for (const value of await period.locator('option').evaluateAll((all) => all.map((o) => o.value))) {
    await period.selectOption(value);
    await expect(page.locator('#app-root .card').first()).toBeVisible();
  }
  await page.locator('[data-subtab=impacts]').click();
  for (const id of ['#impact-factor-select', '#impact-outcome-select', '#impact-lag-select']) {
    for (const value of await page.locator(id + ' option').evaluateAll((all) => all.map((o) => o.value))) {
      await page.locator(id).selectOption(value);
      expect(await page.locator('#app-root').innerText()).not.toMatch(/undefined|NaN|Infinity/);
    }
  }
});

test('The options of an item fit, in Italian and on a narrow phone too', async ({ page }) => {
  test.slow();
  await start(page);
  await restore(page, {
    configItems: ['habits', 'symptoms', 'metrics'].flatMap((block) => [1, 2].map((n) => ({ item_id: block + n, name: 'Voce ' + n, block, input_type: block === 'symptoms' ? 'scale_0_3' : 'boolean', active: true, order: n }))),
    dailyCore: [], dailyLog: []
  });
  await go(page, 'settings');
  await page.locator('#pref-language').selectOption('it');
  await expect(page.getByRole('heading', { name: 'Impostazioni' })).toBeVisible();
  await go(page, 'list');
  const size = page.viewportSize();
  for (const width of [size.width, 360]) {
    await page.setViewportSize({ width, height: size.height });
    for (const block of ['habits', 'symptoms', 'metrics']) {
      const row = page.locator('[data-item=' + block + '1]');
      const options = row.locator('[data-action=list-open]');
      if (await options.isVisible() && await options.getAttribute('aria-expanded') !== 'true') await options.click();
      await expect(row.locator('[data-action=delete-item]')).toBeVisible();
      await check(page, block + ' at ' + width);
    }
  }
});

test('A long name without spaces stays inside the screen', async ({ page }) => {
  await start(page);
  const dates = await lastDays(page, 21);
  await restore(page, {
    configItems: ['habits', 'symptoms', 'metrics'].map((block, i) => ({ item_id: 'i' + i, name: 'W'.repeat(80), block, input_type: 'boolean', active: true, order: 1, weekly_goal: i ? '' : 3 })),
    dailyCore: dates.map((date, n) => ({ date, mood: 1 + n % 5, note: 'x'.repeat(300) })),
    dailyLog: [].concat(...[0, 1, 2].map((i) => dates.filter((d, n) => n % 2).map((date) => ({ date, item_id: 'i' + i, value: 1 }))))
  });
  for (const tab of TABS) {
    await go(page, tab);
    expect(await tooWide(page), tab).toEqual([]);
  }
  await go(page, 'stats');
  for (const part of STATS) {
    await page.locator('[data-subtab=' + part + ']').click();
    expect(await tooWide(page), part).toEqual([]);
  }
  await go(page, 'today');
  await page.locator('.habit-name[data-id=i0]').click();
  expect(await page.locator('.modal-card').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});

test('A text in a backup is never run as code', async ({ page }) => {
  await start(page);
  const x = '<img src=x onerror=window.__ran=1>"\'><script>window.__ran=1</script>';
  const dates = await lastDays(page, 21);
  await restore(page, {
    configItems: ['habits', 'symptoms', 'metrics'].map((block, i) => ({ item_id: 'i' + i + x, name: x, block, input_type: 'boolean', active: true, order: 1, group: x })),
    dailyCore: dates.map((date, i) => ({ date, mood: 1 + i % 5, note: x, symptom_context: x, symptom_time: x, updated_at: x, sleep_hours: 7 })),
    dailyLog: dates.map((date) => ({ date, item_id: 'i0' + x, value: 1, updated_at: x }))
  });
  for (const tab of TABS) await go(page, tab);
  await go(page, 'stats');
  for (const part of STATS) await page.locator('[data-subtab=' + part + ']').click();
  expect(await page.evaluate(() => window.__ran)).toBe(undefined);
});
