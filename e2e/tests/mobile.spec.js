import { expect, test } from '../support/fixtures.js';
import { brazilianCsv, openDemo, register, REPORT_URL, uploadCsv, waitForReport } from '../support/journeys.js';

const WIDTH = 360;
test.use({ viewport: { width: WIDTH, height: 740 }, hasTouch: true, isMobile: true });

/** Com isMobile o navegador alarga o viewport para caber o excesso: compara com a largura pedida. */
async function expectNoHorizontalScroll(page) {
  const width = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth));
  expect(width, `largura da página em ${page.url()}`).toBeLessThanOrEqual(WIDTH);
}

test('páginas públicas cabem em 360px', async ({ page }) => {
  for (const path of ['/', '/entrar.html', '/entrar.html?modo=cadastro', '/privacidade.html', '/404.html']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
    await expectNoHorizontalScroll(page);
  }
});

test('demonstração em 360px', async ({ page }) => {
  await openDemo(page);
  await expectNoHorizontalScroll(page);

  await page.getByRole('navigation', { name: 'Seções do relatório' }).getByRole('link', { name: 'Amostra' }).tap();
  await expect(page.getByRole('heading', { level: 2, name: 'Primeiras linhas' })).toBeInViewport();
  await expectNoHorizontalScroll(page);

  await page.getByRole('link', { name: 'Meus dados' }).tap();
  await expect(page.getByRole('link', { name: 'Vendas de exemplo' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('cadastro, upload e exclusão em 360px', async ({ page }) => {
  await register(page);
  await expectNoHorizontalScroll(page);

  const name = 'um-nome-de-arquivo-bem-comprido-sem-espacos-para-testar-a-quebra-de-linha';
  await uploadCsv(page, `${name}.csv`, brazilianCsv());
  await expect(page).toHaveURL(REPORT_URL);
  await waitForReport(page);
  await expectNoHorizontalScroll(page);

  await page.getByRole('link', { name: 'Meus dados' }).tap();
  await expect(page.getByRole('link', { name })).toBeVisible();
  await expectNoHorizontalScroll(page);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: `Excluir ${name}` }).tap();
  await expect(page.getByText('Nenhum arquivo por aqui ainda')).toBeVisible();
});
