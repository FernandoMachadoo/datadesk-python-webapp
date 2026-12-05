import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openDemo, waitForReport } from '../support/journeys.js';

const docs = (file) => fileURLToPath(new URL(`../../docs/${file}`, import.meta.url));

/** Aqui as fontes reais são necessárias: a captura falha em vez de sair com a fonte reserva. */
async function shoot(page, file) {
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() => [...document.fonts].some((font) => font.status === 'loaded'));
  expect(loaded, 'fontes do Google Fonts carregadas').toBe(true);
  await page.screenshot({ path: docs(file), animations: 'disabled' });
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('capa', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('pronto', { exact: true })).toBeVisible();
    await shoot(page, 'capa.png');
  });

  for (const [colorScheme, file] of [['light', 'relatorio.png'], ['dark', 'relatorio-escuro.png']]) {
    test.describe(colorScheme, () => {
      test.use({ colorScheme });

      test(file, async ({ page }) => {
        await openDemo(page);
        await shoot(page, file);
      });
    });
  }
});

test.describe('celular', () => {
  test.use({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });

  test('mobile.png', async ({ page }) => {
    await openDemo(page);
    await waitForReport(page);
    await shoot(page, 'mobile.png');
  });
});
