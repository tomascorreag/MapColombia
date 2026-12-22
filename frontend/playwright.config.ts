// UI suite: `npm run test:ui`. The runner ships inside the `playwright` package
// (playwright/test), so there is no extra dependency. It starts its own Vite on
// :5198 and stops it afterwards; the smoke / probe scripts keep :5199.
import { existsSync } from 'node:fs';
import { chromium, defineConfig } from 'playwright/test';

const PORT = 5198;
const CI = !!process.env.CI;

// Same fallback as scripts/browser.mjs: use the pinned Chromium when it is
// installed (CI), else the machine's Chrome. PW_CHANNEL=msedge forces one.
const channel = process.env.PW_CHANNEL ?? (existsSync(chromium.executablePath()) ? undefined : 'chrome');

export default defineConfig({
  testDir: 'tests/ui',
  outputDir: 'node_modules/.tmp/playwright',
  fullyParallel: true,
  // each worker is a full WebGL scene; more than this and they starve each other
  workers: CI ? 2 : 6,
  // hosted runners have no GPU: WebGL runs on the CPU (SwiftShader), a few fps
  timeout: CI ? 120_000 : 45_000,
  expect: { timeout: CI ? 20_000 : 8_000 },
  forbidOnly: CI,
  // one retry so a stalled runner does not block a deploy; the report still lists
  // the test as "flaky"
  retries: CI ? 1 : 0,
  // 'github' annotates the failing line on the run page
  reporter: CI ? [['list'], ['github']] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel,
    viewport: { width: 1500, height: 900 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `node scripts/sync-data.mjs && node node_modules/vite/bin/vite.js --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    timeout: 60_000,
  },
});
