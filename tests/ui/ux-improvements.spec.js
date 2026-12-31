'use strict';

/** UX improvements: partial-yesterday nudge, auto-opened optional section, calm day-complete bar, pause on return, desktop day-nav, low-sample threshold note, and iOS Safari tip. */
const { test, expect, check, start, go, saved, restore, acceptDialog, daysAgo, lastDays } = require('./page.js');

const cell = (page, id, date) => page.locator('[data-action=cycle-habit][data-id="' + id + '"][data-date="' + date + '"]');

test('Yesterday partial nudge ignores skipped or auto-only days and helps finish incomplete ones', async ({ page }) => {
  await start(page);
  const d1 = await daysAgo(page, 1);

  // Completely skipped yesterday -> no nudge
  await expect(page.locator('.yesterday-nudge')).toHaveCount(0);

  // Auto-only sleep yesterday -> no nudge
  await restore(page, {
    configItems: [
      { item_id: 'hab_1', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1 },
      { item_id: 'hab_2', name: 'Walk', block: 'habits', input_type: 'boolean', active: true, order: 2 },
      { item_id: 'hab_3', name: 'Junk', block: 'habits', input_type: 'boolean', active: true, order: 3, polarity: 'negative' }
    ],
    dailyCore: [{ date: d1, sleep_hours: 7.5, auto: '{"sleep_hours":7.5}' }],
    dailyLog: []
  });
  await go(page, 'today');
  await expect(page.locator('.yesterday-nudge')).toHaveCount(0);

  // Partially compiled yesterday (mood + 1 habit) -> nudge shows exact missing count
  await restore(page, {
    configItems: [
      { item_id: 'hab_1', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1 },
      { item_id: 'hab_2', name: 'Walk', block: 'habits', input_type: 'boolean', active: true, order: 2 },
      { item_id: 'hab_3', name: 'Junk', block: 'habits', input_type: 'boolean', active: true, order: 3, polarity: 'negative' }
    ],
    dailyCore: [{ date: d1, mood: 4 }],
    dailyLog: [{ date: d1, item_id: 'hab_1', value: 1 }]
  });
  await page.locator('[data-action=restore-replace]').click();
  await acceptDialog(page);
  await go(page, 'today');
  await expect(page.locator('.yesterday-nudge')).toContainText('2 empty boxes left from yesterday');
  await check(page, 'yesterday partial nudge');

  // Complete yesterday selects yesterday, lets user fill remaining empty boxes, and removes nudge on return to today
  await page.locator('[data-action=open-yesterday]').click();
  await expect(page.locator('.day-nav')).toContainText('Yesterday');
  await page.locator('[data-action=fill-no]').click();
  await page.locator('[data-action=go-today]').click();
  await expect(page.locator('.yesterday-nudge')).toHaveCount(0);

  // Dismissing the nudge persists across reload
  await restore(page, {
    configItems: [
      { item_id: 'hab_1', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1 },
      { item_id: 'hab_2', name: 'Walk', block: 'habits', input_type: 'boolean', active: true, order: 2 }
    ],
    dailyCore: [{ date: d1, mood: 4 }],
    dailyLog: []
  });
  await page.locator('[data-action=restore-replace]').click();
  await acceptDialog(page);
  await go(page, 'today');
  await expect(page.locator('.yesterday-nudge')).toContainText('2 empty boxes left from yesterday');
  await page.locator('[data-action=dismiss-yesterday]').click();
  await expect(page.locator('.yesterday-nudge')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.yesterday-nudge')).toHaveCount(0);
});

test('Choosing symptoms during setup opens the optional section automatically on Today', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action=skip-welcome]').click();
  await page.locator('[data-action=pick-set][data-key="body"]').click();
  await page.locator('[data-action=save-picker]').click();
  await expect(page.locator('[data-action=toggle-details]')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.sym-chip').first()).toBeVisible();
  await check(page, 'auto-opened symptoms after setup');
});

test('Calm day-complete confirmation appears only when mood and all active habits are answered', async ({ page }) => {
  await start(page);
  const today = await daysAgo(page, 0);
  await restore(page, {
    configItems: [
      { item_id: 'hab_a', name: 'Walk', block: 'habits', input_type: 'boolean', active: true, order: 1 },
      { item_id: 'hab_b', name: 'Junk food', block: 'habits', input_type: 'boolean', active: true, order: 2, polarity: 'negative' }
    ],
    dailyCore: [],
    dailyLog: []
  });
  await go(page, 'today');
  await expect(page.locator('.day-complete-bar')).toHaveCount(0);

  // Answer habits only -> still incomplete without mood
  await cell(page, 'hab_a', today).click();
  await cell(page, 'hab_b', today).click();
  await expect(page.locator('.day-complete-bar')).toHaveCount(0);

  // Add mood -> calm confirmation appears
  await page.locator('[data-mood="4"]').first().click();
  await expect(page.locator('.day-complete-bar')).toContainText('Today is complete');
  await check(page, 'today is complete');

  // Clearing mood removes confirmation
  await page.locator('[data-mood="4"]').first().click();
  await expect(page.locator('.day-complete-bar')).toHaveCount(0);

  // Re-add mood, then clear one habit (✓ -> ✗ -> empty) -> confirmation disappears
  await page.locator('[data-mood="4"]').first().click();
  await expect(page.locator('.day-complete-bar')).toBeVisible();
  await cell(page, 'hab_a', today).click();
  await expect(page.locator('.day-complete-bar')).toBeVisible(); // ✗ still counts as answered
  await cell(page, 'hab_a', today).click();
  await expect(page.locator('.day-complete-bar')).toHaveCount(0);
});

test('Returning after 3+ days away offers to pause those missed days in one click', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00+01:00')); // after midnight another notice takes that place
  await start(page);
  const d4 = await daysAgo(page, 4);
  const d3 = await daysAgo(page, 3);
  const d1 = await daysAgo(page, 1);

  await restore(page, {
    configItems: [
      { item_id: 'hab_a', name: 'Read', block: 'habits', input_type: 'boolean', active: true, order: 1 },
      { item_id: 'hab_b', name: 'Stretch', block: 'habits', input_type: 'boolean', active: true, order: 2 }
    ],
    dailyCore: [{ date: d4, mood: 4 }],
    dailyLog: []
  });
  await go(page, 'today');
  await expect(page.locator('.tap-tip')).toContainText('Welcome back');
  const pauseBtn = page.locator('[data-action=pause-away]');
  await expect(pauseBtn).toBeVisible();
  await check(page, 'welcome back pause away');

  await pauseBtn.click();
  await expect(page.locator('#pause-from')).toHaveValue(d3);
  await expect(page.locator('#pause-to')).toHaveValue(d1);
  await expect(page.locator('#pause-all')).toBeChecked();
  await page.locator('#pause-form [type=submit]').click();

  await expect(page.locator('[data-action=pause-away]')).toHaveCount(0);
  expect((await saved(page)).configItems.map((v) => v.paused)).toEqual([d3 + '/' + d1, d3 + '/' + d1]);
});

test('Day-nav arrows remain visible and highlight past dates clearly on all screen widths', async ({ page }) => {
  await start(page);
  const prevBtn = page.locator('.day-nav [data-action=step-day][data-delta="-1"]');
  const nextBtn = page.locator('.day-nav [data-action=step-day][data-delta="1"]');
  await expect(prevBtn).toBeVisible();
  await expect(nextBtn).toBeDisabled();

  await prevBtn.click();
  await expect(page.locator('.day-nav')).toHaveClass(/\bpast\b/);
  await expect(page.locator('.day-nav')).toContainText('Yesterday');
  await expect(page.locator('.mood-card .card-title')).toContainText('How did it go?');
  await check(page, 'past day nav');

  await nextBtn.click();
  await expect(page.locator('.day-nav')).not.toHaveClass(/\bpast\b/);
  await expect(page.locator('.day-nav')).toContainText('Today');
});

test('Impacts explains remaining days needed on Little data factors in EN and IT', async ({ page }) => {
  await start(page);
  const dates = await lastDays(page, 10);
  await restore(page, {
    configItems: [{ item_id: 'hab_rare', name: 'Sauna', block: 'habits', input_type: 'boolean', active: true, order: 1 }],
    dailyCore: dates.map((date, i) => ({ date, mood: i < 2 ? 5 : 3 })),
    dailyLog: dates.map((date, i) => ({ date, item_id: 'hab_rare', value: i < 2 ? 1 : -1 }))
  });

  await go(page, 'stats');
  await page.locator('[data-subtab=impacts]').click();
  await page.locator('[data-action=toggle-more][data-key=rest]').click();
  await expect(page.locator('.impact-row')).toContainText('Little data');
  await expect(page.locator('.impact-need')).toContainText('Needs 3 more days with it (min 5)');
  await check(page, 'impacts low sample explanation en');

  await go(page, 'settings');
  await page.locator('#pref-language').selectOption('it');
  await go(page, 'stats');
  await page.locator('[data-subtab=impacts]').click();
  const restMore = page.locator('[data-action=toggle-more][data-key=rest]');
  if (await restMore.isVisible() && await restMore.getAttribute('aria-expanded') !== 'true') await restMore.click();
  await expect(page.locator('.impact-need')).toContainText('Servono altri 3 giorni con (min 5)');
  await check(page, 'impacts low sample explanation it');
});

test('Settings shows the iOS Home Screen persistence warning on iPhone Safari tabs only', async ({ page, browserName }) => {
  await start(page);
  await go(page, 'settings');
  if (browserName === 'webkit') {
    await expect(page.locator('.safari-tip')).toContainText('Add this page to the Home Screen');
    await expect(page.locator('.safari-tip')).not.toContainText('keeps its own copy');
    await check(page, 'settings safari tip empty');

    await go(page, 'today');
    await page.locator('[data-mood="4"]').first().click();
    await go(page, 'settings');
    await expect(page.locator('.safari-tip')).toContainText('keeps its own copy');
    await check(page, 'settings safari tip with data');
  } else {
    await expect(page.locator('.safari-tip')).toHaveCount(0);
  }
});
