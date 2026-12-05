import { test as base, expect } from '@playwright/test';

/**
 * Isola os testes da rede externa (Google Fonts) e reprova qualquer erro de script,
 * violação de CSP ou resposta 5xx durante a jornada.
 */
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
      route.fulfill({ status: 200, contentType: 'text/css', body: '' }),
    );
    await use(context);
  },
  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      // Respostas 4xx esperadas também aparecem no console como falha de recurso
      if (message.type() !== 'error' || message.text().startsWith('Failed to load resource')) return;
      problems.push(`console: ${message.text()}`);
    });
    page.on('response', (response) => {
      if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`);
    });
    await use(page);
    expect(problems, 'erros no navegador').toEqual([]);
  },
});

export { expect };
