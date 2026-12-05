import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';

export const REPORT_URL = /\/dataset\.html\?id=\d+$/;

export const newAccount = () => ({
  name: 'Pessoa de Teste',
  email: `e2e-${randomUUID()}@teste.com`,
  password: randomUUID(),
});

export async function register(page, account = newAccount()) {
  await page.goto('/entrar.html?modo=cadastro');
  await page.getByLabel('Nome', { exact: true }).fill(account.name);
  await page.getByLabel('E-mail').fill(account.email);
  await page.getByLabel('Senha').fill(account.password);
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page).toHaveURL(/\/datasets\.html$/);
  await expect(page.getByRole('button', { name: 'Escolher arquivo' })).toBeVisible();
  return account;
}

export async function openDemo(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ver um relatório pronto' }).click();
  await expect(page).toHaveURL(REPORT_URL);
  await waitForReport(page);
}

/** Pronto quando cada painel assíncrono terminou de carregar, sem erro. */
export async function waitForReport(page) {
  await expect(page.getByRole('navigation', { name: 'Seções do relatório' })).toBeVisible();
  await expect(page.locator('#report [aria-busy="true"], #report[aria-busy="true"]')).toHaveCount(0);
  await expect(page.locator('#report .skeleton')).toHaveCount(0);
  await expect(page.locator('#report .state--error')).toHaveCount(0);
}

export async function uploadCsv(page, name, buffer) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivo' }).click();
  await (await chooser).setFiles({ name, mimeType: 'text/csv', buffer });
}

/** CSV no formato brasileiro: ponto e vírgula, 1.234,50 e dd/mm/aaaa. */
export function brazilianCsv() {
  const regions = ['Sudeste', 'Sul', 'Norte'];
  const lines = ['data;regiao;receita;lucro'];
  for (let index = 0; index < 60; index += 1) {
    const day = String((index % 27) + 1).padStart(2, '0');
    const month = String(Math.floor(index / 5) + 1).padStart(2, '0');
    const revenue = (regions.length - (index % regions.length)) * 1000 + index * 7 + 0.5;
    const format = (value) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    lines.push(`${day}/${month}/2025;${regions[index % regions.length]};${format(revenue)};${format(revenue * 0.2 + index)}`);
  }
  return Buffer.from(lines.join('\n'), 'utf-8');
}
