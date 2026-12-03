import { defineConfig, devices } from '@playwright/test';
import { loadEnvConfig } from './helpers/env.ts';

const env = loadEnvConfig();

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],
  use: {
    baseURL: env.baseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'tier1-desktop',
      testDir: './tests/tier1',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'tier1-mobile',
      testDir: './tests/tier1',
      grep: /@responsive/,
      use: {
        ...devices['Pixel 7'],
      },
    },
    {
      name: 'tier2-functional',
      testDir: './tests/tier2',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'tier2-reduced-motion',
      testDir: './tests/tier2',
      grep: /@reduced-motion/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        contextOptions: {
          reducedMotion: 'reduce',
        },
      },
    },
    {
      name: 'tier2-no-webgl',
      testDir: './tests/tier2',
      grep: /@no-webgl/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          args: ['--disable-webgl', '--disable-3d-apis', '--use-gl=disabled'],
        },
      },
    },
    {
      name: 'tier3-integration',
      testDir: './tests/tier3',
      workers: 1,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'tier4-journeys',
      testDir: './tests/tier4',
      workers: 1,
      timeout: 120_000,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
