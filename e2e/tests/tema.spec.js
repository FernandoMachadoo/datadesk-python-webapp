import { expect, test } from '../support/fixtures.js';
import { openDemo, waitForReport } from '../support/journeys.js';

const html = (page) => page.locator('html');
const background = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('tema escuro é aplicado e persiste entre páginas e recargas', async ({ page }) => {
  await openDemo(page);
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  const light = await background(page);

  await page.getByRole('button', { name: 'Usar tema escuro' }).click();
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Usar tema claro' })).toBeVisible();
  await expect.poll(() => background(page)).not.toBe(light);

  await page.reload();
  await waitForReport(page);
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: 'Meus dados' }).click();
  await expect(page).toHaveURL(/\/datasets\.html$/);
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('button', { name: 'Usar tema claro' }).click();
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
});

test.describe('preferência do sistema', () => {
  test.use({ colorScheme: 'dark' });

  test('sem escolha salva, segue o tema escuro do sistema', async ({ page }) => {
    await page.goto('/');
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  });
});
