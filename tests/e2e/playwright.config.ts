import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { E2E_WEB_URL } from './helpers/env';

const MACOS_CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function resolveExecutablePath(): string | undefined {
  const override = process.env.PLAYWRIGHT_EXECUTABLE_PATH?.trim();
  if (override) {
    return override;
  }
  if (fs.existsSync(MACOS_CHROME_PATH)) {
    return MACOS_CHROME_PATH;
  }
  return undefined;
}

const executablePath = resolveExecutablePath();

export default defineConfig({
  testDir: './specs',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],
  outputDir: 'test-results',
  use: {
    baseURL: E2E_WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
});
