import { defineConfig } from '@playwright/test'

/** Uses a browser that is already installed: Edge on Windows, or set E2E_CHANNEL=chrome. */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  workers: 1,
  reporter: 'list',
  use: { actionTimeout: 8000, baseURL: 'http://localhost:3105', channel: process.env.E2E_CHANNEL || 'msedge', viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }, locale: 'hi-IN', timezoneId: 'Asia/Kolkata', hasTouch: true, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: 'node tests/e2e/server.mjs', url: 'http://localhost:3105/api/health', timeout: 60000, reuseExistingServer: false },
})
