import { expect, test } from '../support/fixtures.js';
import { brazilianCsv, register, REPORT_URL, uploadCsv, waitForReport } from '../support/journeys.js';

test('cadastro, upload, relatório e exclusão do arquivo e da conta', async ({ page }) => {
  const account = await register(page);
  await expect(page.getByText('Nenhum arquivo por aqui ainda')).toBeVisible();

  await test.step('envia um CSV no formato brasileiro', async () => {
    await uploadCsv(page, 'vendas-e2e.csv', brazilianCsv());
    await expect(page).toHaveURL(REPORT_URL);
    await waitForReport(page);
  });

  await test.step('lê o relatório e troca o cálculo', async () => {
    await expect(page.getByRole('heading', { level: 1, name: 'vendas-e2e' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Modo demonstração' })).toBeHidden();
    await expect(page.getByRole('heading', { level: 3, name: /Sudeste concentra \d+% de receita/ })).toBeVisible();

    const columns = page.getByRole('region', { name: 'Tabela de colunas' });
    await expect(columns.getByRole('row', { name: /^data Data/ })).toBeVisible();
    await expect(columns.getByRole('row', { name: /^regiao Categoria/ })).toBeVisible();
    await expect(columns.getByRole('row', { name: /^receita Número/ })).toBeVisible();

    const categories = page.locator('#categorias');
    await categories.getByLabel('Cálculo').selectOption({ label: 'Contagem' });
    await expect(categories.getByRole('listitem')).toHaveCount(3);
    await expect(categories.getByRole('listitem').first()).toContainText('20');
    await expect(categories.getByLabel('Valor')).toBeDisabled();
  });

  await test.step('exclui o arquivo só depois de confirmar', async () => {
    await page.getByRole('link', { name: 'Meus dados' }).click();
    const remove = page.getByRole('button', { name: 'Excluir vendas-e2e' });

    page.once('dialog', (dialog) => dialog.dismiss());
    await remove.click();
    await expect(page.getByRole('link', { name: 'vendas-e2e' })).toBeVisible();

    page.once('dialog', (dialog) => dialog.accept());
    await remove.click();
    await expect(page.getByRole('link', { name: 'vendas-e2e' })).toHaveCount(0);
    await expect(page.getByText('Nenhum arquivo por aqui ainda')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Nenhum arquivo por aqui ainda')).toBeVisible();
  });

  await test.step('sai, entra de novo e exclui a conta', async () => {
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/entrar\.html$/);
    await page.getByLabel('E-mail').fill(account.email);
    await page.getByLabel('Senha').fill(account.password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(/\/datasets\.html$/);

    await page.getByRole('button', { name: 'Excluir minha conta' }).click();
    const confirm = page.getByRole('button', { name: 'Excluir definitivamente' });
    await expect(confirm).toBeDisabled();
    await page.getByLabel(/digite EXCLUIR/).fill('EXCLUIR');
    await confirm.click();
    await expect(page.getByText('Sua conta e seus arquivos foram excluídos.')).toBeVisible();

    await page.goto('/entrar.html');
    await page.getByLabel('E-mail').fill(account.email);
    await page.getByLabel('Senha').fill(account.password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'E-mail ou senha incorretos.' })).toBeVisible();
  });
});

test('arquivo que não é CSV é recusado com explicação', async ({ page }) => {
  await register(page);
  await uploadCsv(page, 'notas.txt', Buffer.from('a;b\n1;2'));
  await expect(page.getByRole('alert')).toHaveText('Envie um arquivo com extensão .csv.');
  await expect(page).toHaveURL(/\/datasets\.html$/);
});
