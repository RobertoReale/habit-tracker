'use strict';

const { defineConfig, devices } = require('@playwright/test');

// The page as it is published: see tests/ui/server.js. Not the port of anything else that may be running.
const PORT = Number(process.env.UI_PORT || 8917);

module.exports = defineConfig({
  testDir: 'tests/ui',
  testMatch: '*.spec.js',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0, // a second failure is a fault, not a slow machine
  workers: 2,
  timeout: 30000,
  expect: { timeout: 5000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  outputDir: 'node_modules/.cache/ui-tests',
  use: {
    baseURL: 'http://127.0.0.1:' + PORT + '/',
    locale: 'en-US',
    timezoneId: 'Europe/Rome',
    actionTimeout: 8000,
    trace: 'retain-on-failure'
  },
  // On the next port, the address of before: another place for the browser.
  webServer: { command: 'node tests/ui/server.js ' + PORT, url: 'http://127.0.0.1:' + PORT + '/version.txt', reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'computer', use: { browserName: 'chromium', viewport: { width: 1366, height: 768 }, colorScheme: 'light' } },
    { name: 'phone', use: Object.assign({}, devices['Pixel 7'], { colorScheme: 'dark' }) },
    { name: 'iphone', use: Object.assign({}, devices['iPhone 14'], { colorScheme: 'light' }) }
  ]
});
