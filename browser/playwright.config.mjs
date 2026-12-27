import { defineConfig } from '@playwright/test';

// Parallel checkouts need separate ports. Browser storage is also per origin.
// Linux hands out ports from 32768 to outgoing connections, so stay below.
const port = process.env.LOOKLEAF_PORT || '27900';
const baseURL = `http://127.0.0.1:${port}/`;
// Use installed Chrome locally. CI can set this to an empty value for Playwright's Chromium.
const channel = process.env.LOOKLEAF_BROWSER_CHANNEL ?? 'chrome';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  globalSetup: './one-run.mjs',
  workers: 2, // Each one is a Chrome with several processes.
  timeout: 45_000,
  reporter: 'list',
  use: {
    baseURL,
    channel: channel || undefined,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'npm start',
    cwd: '..',
    url: baseURL,
    env: { LOOKLEAF_PORT: port },
    reuseExistingServer: false,
  },
});
