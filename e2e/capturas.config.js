import { defineConfig } from '@playwright/test';
import base from './playwright.config.js';

/** Atualiza as imagens de docs/. Fica fora de `playwright test` para os testes não alterarem o repositório. */
export default defineConfig({
  ...base,
  testDir: './capturas',
  outputDir: './test-results/capturas',
  reporter: [['list'], ['./support/cleanup-reporter.js']],
});
