import {defineConfig, devices} from '@playwright/test';

const baseURL = process.env.TEST_BASE_URL || 'http://127.0.0.1:8766';
export default defineConfig({
  testDir: './tests/browser',
  timeout: 120_000,
  globalTimeout: 12 * 60_000,
  expect: {timeout: 10_000},
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['html', {open: 'never'}]],
  use: {baseURL, actionTimeout: 10_000, trace: 'retain-on-failure', screenshot: 'only-on-failure'},
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome'], browserName: 'chromium'}}],
  webServer: process.env.TEST_BASE_URL ? undefined : {
    command: 'python -m tests.browser_server',
    url: baseURL + '/healthz',
    timeout: 90_000,
    env: {UPSCALE_GPU: '0', UPSCALE_FORWARD: '0'},
  },
});
