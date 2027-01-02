'use strict';

/** The order of the items is the one of the user, everywhere; and any item can be found, changed and deleted. */
const { test, expect, check, start, go, saved, restore, acceptDialog, openDetails } = require('./page.js');

const item = (id, name, order, more) => ({ item_id: id, name, block: 'habits', input_type: 'boolean', active: true, order, ...more });
const FEW = [item('a', 'Apple', 1, { group: 'health' }), item('b', 'Bread', 2, { group: 'home' }), item('c', 'Cake', 3, { polarity: 'negative' }), item('d', 'Dates', 4, { group: 'health' })];
const MANY = Array.from({ length: 24 }, (_, i) => item('h' + i, 'Habit ' + i, i + 1));

async function open(page, configItems) {
  await start(page);
  await restore(page, { configItems, dailyCore: [], dailyLog: [] });
  await go(page, 'list');
}

const inToday = (page) => page.locator('.habit-grid button.habit-name > span').evaluateAll((all) => all.map((el) => el.firstChild.textContent.trim()));
const inItems = (page) => page.locator('#list-habits .list-item-title').allTextContents();

/** Holds the dots of a row and brings them to a height of the screen, as a finger does: many small moves. */
async function drag(page, id, toY, isThere) {
  const box = await page.locator('[data-item="' + id + '"] .drag-handle').boundingBox();
  const x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, toY, { steps: 12 });
  if (isThere) await page.waitForFunction(isThere);
  await page.waitForTimeout(60);
  await page.mouse.up();
}

test('A habit can be dragged anywhere, past other groups and the things to avoid', async ({ page }) => {
  await open(page, FEW);
  await page.locator('#list-habits').scrollIntoViewIfNeeded();
  const target = await page.locator('[data-item="b"]').boundingBox();
  await page.locator('[data-item="d"]').scrollIntoViewIfNeeded();
  await drag(page, 'd', (await page.locator('[data-item="b"]').boundingBox() || target).y + 4);
  expect(await inItems(page)).toEqual(['Apple', 'Dates', 'Bread', 'Cake']);
  await go(page, 'today');
  expect(await inToday(page)).toEqual(['Apple', 'Dates', 'Bread', 'Cake']);
  await page.reload();
  expect(await inToday(page)).toEqual(['Apple', 'Dates', 'Bread', 'Cake']);
});

test('Held near the bottom, the page scrolls and the row goes to the end of a long list', async ({ page }) => {
  await open(page, MANY);
  await page.evaluate(() => window.scrollTo(0, 0));
  const nav = await page.locator('.mobile-nav').boundingBox();
  const bottom = (nav ? nav.y : page.viewportSize().height) - 5;
  await drag(page, 'h1', bottom, () => !document.querySelector('#list-habits .dragged').nextElementSibling);
  const names = await inItems(page);
  expect(names[names.length - 1]).toBe('Habit 1');
  expect(names[0]).toBe('Habit 0');
  expect(new Set((await saved(page)).configItems.map((v) => v.order)).size).toBe(24);
});

test('A hidden item keeps its place while the others move, also with the arrows', async ({ page }) => {
  await open(page, [FEW[0], { ...FEW[1], active: false }, FEW[2], FEW[3]]);
  const options = page.locator('[data-item="d"] [data-action=list-open]');
  if (await options.isVisible()) await options.click();
  await page.locator('[data-action=move-item][data-id=d][data-dir="-1"]').click();
  expect(await inItems(page)).toEqual(['Apple', 'Dates', 'Cake']);
  const order = Object.fromEntries((await saved(page)).configItems.map((v) => [v.item_id, v.order]));
  expect(order).toEqual({ a: 1, b: 2, d: 3, c: 4 });
});

test('Choosing from the suggestions does not undo the order', async ({ page }) => {
  await open(page, FEW);
  const options = page.locator('[data-item="d"] [data-action=list-open]');
  if (await options.isVisible()) await options.click();
  for (let i = 0; i < 3; i++) await page.locator('[data-action=move-item][data-id=d][data-dir="-1"]').click();
  await page.locator('[data-action=open-picker]').click();
  await page.locator('[data-action=pick-item][data-id=hab_read]').click();
  await page.locator('[data-action=save-picker]').click();
  expect(await inItems(page)).toEqual(['Dates', 'Apple', 'Bread', 'Cake', 'Read']);
});

test('From a name in Today to its place in the list', async ({ page }) => {
  await open(page, MANY);
  await go(page, 'today');
  await page.locator('button.habit-name[data-id=h20]').click();
  await page.locator('[data-action=show-in-list]').click();
  await expect(page.locator('[data-item=h20]')).toBeInViewport();
  await expect(page.locator('[data-action=move-item][data-id=h20]').first()).toBeVisible();
});

test('Search finds an item by any part of its name, hidden ones too', async ({ page }) => {
  await open(page, MANY.concat(item('x', 'Caffè lungo', 30), item('y', 'Old coffee', 31, { active: false }), item('s', 'Tension', 1, { block: 'symptoms' }), item('t', 'Office', 2, { block: 'symptoms', parent_id: 's' })));
  const search = page.locator('#item-search');
  const found = page.locator('#item-lists .list-item-title');
  await search.pressSequentially('CAFFE');
  await expect(search).toBeFocused();
  await expect(found).toHaveText(['Caffè lungo']);
  await expect(page.locator('.drag-handle')).toHaveCount(0); // among a few of them there is no place to move to
  await search.fill('coffee');
  await expect(found).toHaveText(['Old coffee']);
  await check(page, 'search');
  await search.fill('office');
  await expect(found).toHaveText(['Tension']);
  await search.fill('nothing');
  await expect(page.locator('#item-lists')).toHaveText('No item with this name.');
  await go(page, 'today');
  await go(page, 'list');
  await expect(search).toHaveValue('');
});

test('A short list has no search', async ({ page }) => {
  await open(page, FEW);
  await expect(page.locator('#item-search')).toHaveCount(0);
});

test('A number just added is on the screen, and its name is the way to delete it', async ({ page }) => {
  await start(page);
  await page.locator('.habit-card [data-action=open-add-item]').click();
  await page.locator('input[name=m-block][value=metrics]').check({ force: true });
  await page.locator('#m-name').fill('Glasses of water');
  await page.locator('#item-modal-form [type=submit]').click();
  const name = page.locator('.metric-name', { hasText: 'Glasses of water' });
  await expect(name).toBeInViewport();
  await page.locator('.metric-box', { has: name }).locator('[data-delta="1"]').click();
  await name.click();
  await page.locator('.modal-card [data-action=delete-item]').click();
  expect(await acceptDialog(page)).toContain('Glasses of water');
  expect(page.asked).toEqual([]);
  await expect(name).toHaveCount(0);
  const kept = await saved(page);
  expect(kept.configItems.some((v) => v.name === 'Glasses of water')).toBe(false);
  expect(kept.dailyLog.filter((row) => row.value !== 0 && /^met_/.test(row.item_id))).toEqual([]);
});

test('The numbers follow their order, screen time included', async ({ page }) => {
  await open(page, [item('n', 'Coffees', 1, { block: 'metrics', input_type: 'number' }), item('met_screen', 'Screen', 2, { block: 'metrics', input_type: 'number' })]);
  await go(page, 'today');
  await openDetails(page);
  await expect(page.locator('.metrics-split .metric-name')).toHaveText([/Coffees/, /Screen/]);
});
