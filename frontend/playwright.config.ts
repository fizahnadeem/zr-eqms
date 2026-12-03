import { defineConfig, devices } from '@playwright/test'

const PORT = 3100
const baseURL = `http://localhost:${PORT}`

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    channel: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Pure logic: quote verification, attainment, readiness, validation. No browser or server needed.
    { name: 'unit', testDir: './tests/unit' },
    { name: 'desktop', testDir: './tests/e2e', grepInvert: /@mobile/, use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    // 5-design.md / 1.5: works from 360px width.
    { name: 'mobile', testDir: './tests/e2e', grep: /@mobile/, use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 780 }, hasTouch: true } },
  ],
  webServer: process.argv.includes('--project=unit')
    ? undefined
    : {
        command: `pnpm start -p ${PORT}`,
        url: `${baseURL}/sign-in`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: { NEXT_TELEMETRY_DISABLED: '1' },
      },
})
