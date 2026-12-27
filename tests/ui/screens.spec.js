'use strict';

const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, go, openDemo, start, restore, lastDays } = require('./page.js');

const TABS = ['today', 'month', 'stats', 'list', 'settings'];
const STATS = ['overview', 'numbers', 'impacts', 'symptoms', 'notes'];

/** What is wider than the screen, from the outside in. Something that scrolls by itself is fine. */
function tooWide(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    const wide = [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > width + 1);
    return wide.filter((el) => !wide.some((other) => other !== el && el.contains(other))).map((el) => el.outerHTML.slice(0, 120)).slice(0, 5);
  });
}

/** Nothing sticks out of the screen, no text is broken, and the rules of accessibility are kept. */
async function check(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0)); // or the header covers what is being measured
  expect(await tooWide(page), name).toEqual([]);
  expect(await page.locator('body').innerText(), name).not.toMatch(/undefined|NaN|\[object|Infinity|\{\w+\}/);
  const found = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(found.violations.map((v) => v.id + ': ' + v.nodes[0].html.slice(0, 160)), name).toEqual([]);
}

test('Every screen, with two months of days', async ({ page }) => {
  test.slow();
  await openDemo(page);
  for (const tab of TABS) {
    await go(page, tab);
    await check(page, tab);
  }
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
