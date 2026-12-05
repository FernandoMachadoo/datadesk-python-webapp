import { expect, test } from '../support/fixtures.js';
import { openDemo } from '../support/journeys.js';

test('demonstração abre o relatório sem cadastro e é somente leitura', async ({ page }) => {
  await openDemo(page);

  await expect(page.getByRole('heading', { level: 1, name: 'Vendas de exemplo' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Modo demonstração' })).toBeVisible();
  for (const section of ['Achados', 'Totais por categoria', 'Evolução mensal', 'Distribuição', 'Correlações', 'Colunas', 'Primeiras linhas']) {
    await expect(page.getByRole('heading', { level: 2, name: section })).toBeVisible();
  }
  await expect(page.getByRole('heading', { level: 3, name: /concentra \d+% de receita/ })).toBeVisible();
  await expect(page.getByRole('group', { name: /^Evolução mensal de receita/ })).toBeVisible();
  await expect(page.getByRole('group', { name: /^Distribuição de receita/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Primeiras linhas do arquivo' }).getByRole('row')).toHaveCount(21);

  await page.getByRole('link', { name: 'Meus dados' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dados da demonstração' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Vendas de exemplo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Escolher arquivo' })).toBeHidden();
  await expect(page.getByRole('button', { name: /^Excluir/ })).toHaveCount(0);
});
