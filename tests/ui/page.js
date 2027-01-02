/** What the tests of the interface have in common. */
'use strict';

const base = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const DAYS = 'tracker_local_db_v3';

/** The page, which fails the test if anything goes wrong inside it or if it asks something to the outside. */
const test = base.test.extend({
  page: async ({ page, baseURL }, use) => {
    const wrong = [];
    page.on('pageerror', (e) => wrong.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|network connection|Internet/i.test(m.text())) wrong.push(m.text()); });
    page.asked = []; // the questions of the browser, always answered yes
    page.on('dialog', (d) => { page.asked.push(d.message()); d.accept(); });
    page.on('request', (r) => { if (!r.url().startsWith(baseURL) && /^http/.test(r.url())) wrong.push('asks ' + r.url()); });
    await use(page);
    base.expect(wrong).toEqual([]);
  }
});

/** Opens the page and gets past the welcome, with the list it offers. */
async function start(page) {
  await page.goto('/');
  await page.locator('[data-action=skip-welcome]').click();
  await page.locator('[data-action=save-picker]').click();
  await base.expect(page.locator('[data-mood="4"]').first()).toBeVisible();
}

async function go(page, tab) {
  const nav = page.locator(tab === 'settings' ? '.header-actions [data-nav=settings]' : '[data-nav=' + tab + ']:visible').first();
  await nav.click();
}

/** The statistics, on two months of invented days. */
async function openDemo(page) {
  await start(page);
  await go(page, 'stats');
  await page.locator('[data-action=load-demo]').click();
  await go(page, 'stats');
}

/** The days as they are kept in the browser. */
function saved(page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? TrackerPack.unpack(JSON.parse(raw)) : null;
  }, DAYS);
}

/** Accepts (or reads) the custom alert/confirm dialog inside #dialog-root. */
async function acceptDialog(page, waitHidden = true) {
  const dlg = page.locator('#dialog-root .modal-card');
  await dlg.waitFor({ state: 'visible' });
  const text = await dlg.innerText();
  await page.locator('#dialog-root [data-action=dialog-ok]').click();
  if (waitHidden) await dlg.waitFor({ state: 'hidden' });
  return text;
}

/** Restores a backup made of these days, in the way a person would. */
async function restore(page, db) {
  await go(page, 'settings');
  await page.locator('#import-json-input').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(typeof db === 'string' ? db : JSON.stringify(db))
  });
  await page.locator('#dialog-root .modal-card, #modal-root .modal-card').first().waitFor({ state: 'visible' });
  if (await page.locator('#dialog-root .modal-card').isVisible()) {
    const isConfirm = await page.locator('#dialog-root [data-action=dialog-cancel]').count() > 0;
    if (!isConfirm) return acceptDialog(page);
    const text = await acceptDialog(page, false);
    await base.expect(page.locator('#dialog-root .modal-card')).toContainText(/Backup restored|Restore failed/i);
    await acceptDialog(page);
    return text;
  }
  return '';
}

/** YYYY-MM-DD, that many days ago, in the time zone of the page. */
function daysAgo(page, n) {
  return page.evaluate((back) => TrackerAnalytics.addDays(TrackerAnalytics.todayYMD(), -back), n);
}

function lastDays(page, n) {
  return page.evaluate((count) => {
    const today = TrackerAnalytics.todayYMD();
    return TrackerAnalytics.listDatesBetween(TrackerAnalytics.addDays(today, 1 - count), today);
  }, n);
}

/** The numbers, the note and the symptoms are behind a button. */
async function openDetails(page) {
  const more = page.locator('[data-action=toggle-details]');
  if (await more.count() && await more.getAttribute('aria-expanded') !== 'true') await more.click();
}

/** What is wider than the screen, from the outside in. Something that scrolls by itself is fine. */
function tooWide(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    const wide = [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > width + 1);
    return wide.filter((el) => !wide.some((other) => other !== el && el.contains(other))).map((el) => el.outerHTML.slice(0, 120)).slice(0, 5);
  });
}

/** The buttons with a text wider than they are: it would end up over the ones beside. */
function spilling(page) {
  return page.evaluate(() => [...document.querySelectorAll('button, .btn')]
    .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
    .map((el) => el.innerText + ': ' + el.scrollWidth + ' in ' + el.clientWidth).slice(0, 5));
}

/** Nothing sticks out of the screen or of its button, no text is broken, and the rules of accessibility are kept. */
async function check(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0)); // or the header covers what is being measured
  base.expect(await tooWide(page), name).toEqual([]);
  base.expect(await spilling(page), name).toEqual([]);
  base.expect(await page.locator('body').innerText(), name).not.toMatch(/undefined|NaN|\[object|Infinity|\{\w+\}/);
  const found = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  base.expect(found.violations.map((v) => v.id + ': ' + v.nodes[0].html.slice(0, 160)), name).toEqual([]);
}

module.exports = { test, check, tooWide, expect: base.expect, DAYS, start, go, openDemo, saved, restore, acceptDialog, daysAgo, lastDays, openDetails };
