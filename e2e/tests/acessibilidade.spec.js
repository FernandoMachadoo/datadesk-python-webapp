import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../support/fixtures.js';
import { openDemo, register } from '../support/journeys.js';

async function expectAccessible(page, label) {
  // Sem preload o axe não baixa as folhas externas por XHR, o que a CSP (connect-src 'self') bloquearia
  const { violations } = await new AxeBuilder({ page }).options({ preload: false }).analyze();
  const grave = violations
    .filter((violation) => ['serious', 'critical'].includes(violation.impact))
    .map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.map((node) => `${node.target.join(' ')}: ${node.failureSummary}`) }));
  expect.soft(grave, label).toEqual([]);
}

for (const theme of ['light', 'dark']) {
  test.describe(`axe no tema ${theme === 'dark' ? 'escuro' : 'claro'}`, () => {
    test.use({ colorScheme: theme });

    test('páginas públicas', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByText('pronto', { exact: true })).toBeVisible();
      await expectAccessible(page, 'capa');

      await page.goto('/entrar.html');
      await expectAccessible(page, 'entrar');
      await page.getByRole('button', { name: 'Entrar', exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await expectAccessible(page, 'entrar com erro');
      await page.getByRole('tab', { name: 'Criar conta' }).click();
      await expectAccessible(page, 'cadastro');

      await page.goto('/privacidade.html');
      await expectAccessible(page, 'privacidade');
      await page.goto('/404.html');
      await expectAccessible(page, '404');
    });

    test('relatório e estante da demonstração', async ({ page }) => {
      await openDemo(page);
      await expectAccessible(page, 'relatório');
      await page.getByRole('link', { name: 'Meus dados' }).click();
      await expect(page.getByRole('link', { name: 'Vendas de exemplo' })).toBeVisible();
      await expectAccessible(page, 'estante da demonstração');
    });

    test('estante de uma conta própria', async ({ page }) => {
      await register(page);
      await expect(page.getByText('Nenhum arquivo por aqui ainda')).toBeVisible();
      await expectAccessible(page, 'estante vazia');
      await page.getByRole('button', { name: 'Usar dados de exemplo' }).click();
      await expect(page).toHaveURL(/dataset\.html/);
      await page.goto('/datasets.html');
      await expect(page.getByRole('link', { name: 'Vendas de exemplo' })).toBeVisible();
      await page.getByRole('button', { name: 'Excluir minha conta' }).click();
      await expectAccessible(page, 'estante com arquivo e exclusão de conta aberta');
    });
  });
}
