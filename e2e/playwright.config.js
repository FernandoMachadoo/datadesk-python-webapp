import { defineConfig, devices } from '@playwright/test';
import { BASE_URL, DATA_DIR, PORT, pythonPath } from './support/env.js';

export default defineConfig({
  testDir: './tests',
  // Um só worker: o servidor de teste usa SQLite e a conta de demonstração é compartilhada
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['html', { open: 'never' }], ['./support/cleanup-reporter.js']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: BASE_URL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: 'light',
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `"${pythonPath()}" server.py`,
    url: `${BASE_URL}/health`,
    // Reaproveitar um servidor alheio traria o rate limit e um banco que não é o de teste
    reuseExistingServer: false,
    env: { E2E_PORT: String(PORT), E2E_DATA_DIR: DATA_DIR },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
