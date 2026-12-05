// Mocks derivados de .ai/contracts/api-contract.md (formatos conferidos com o backend). Somente para testes.
import { vi } from 'vitest';

export const user = { id: 1, name: 'Ana', email: 'ana@example.com', is_demo: false };
export const demoUser = { id: 2, name: 'Visitante', email: 'demo@datadesk.dev', is_demo: true };

export const summary = (overrides = {}) => ({
  id: 7,
  name: 'Vendas',
  row_count: 1200,
  column_count: 4,
  completeness_pct: 98.5,
  created_at: '2025-08-07T15:00:00+00:00',
  ...overrides,
});

const numberColumn = (name) => ({
  name,
  type: 'number',
  missing: 0,
  missing_pct: 0,
  unique: 900,
  stats: { min: 1, max: 100, mean: 40, median: 35, sum: 48000 },
});

export const detail = (columns) => ({
  ...summary(),
  profile: {
    rows: 1200,
    completeness_pct: 98.5,
    duplicate_rows: 3,
    columns: columns ?? [
      { name: 'data', type: 'date', missing: 0, missing_pct: 0, unique: 300, range: { start: '2025-01-02', end: '2025-08-07' } },
      { name: 'regiao', type: 'category', missing: 2, missing_pct: 0.2, unique: 4, top: [{ value: 'Sul', count: 500 }] },
      numberColumn('quantidade'),
      numberColumn('receita'),
    ],
  },
});

export const analyses = {
  insights: [
    { kind: 'concentration', headline: 'Sul concentra 46% de receita', detail: 'Somando muito.' },
    { kind: 'quality', headline: 'Os dados estão completos', detail: 'Nenhuma célula vazia.' },
  ],
  aggregate: [
    { label: 'Sul', value: 300 },
    { label: 'Norte', value: 100 },
  ],
  timeseries: [
    { period: '2025-01', value: 10 },
    { period: '2025-03', value: 30 },
  ],
  histogram: {
    column: 'receita',
    mean: 40,
    median: 35,
    above: 2,
    bins: [
      { start: 0, end: 50, count: 8 },
      { start: 50, end: 100, count: 4 },
    ],
  },
  correlations: {
    columns: ['quantidade', 'receita'],
    matrix: [
      [1, 0.8],
      [0.8, 1],
    ],
  },
  preview: { columns: ['data', 'regiao', 'receita'], rows: [['2025-08-07', null, 1234.5]] },
};

/** @param {number} status @param {unknown} [body] @param {Record<string, string>} [headers] */
export const reply = (status, body, headers = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body ?? null), { status, headers });

/**
 * Substitui o fetch por uma tabela "MÉTODO /caminho" (sem a consulta). Rota ausente responde 404 explícito.
 * @param {Record<string, unknown>} routes valor: corpo (200), Response ou função (url, init) que devolve um dos dois
 */
export function mockApi(routes) {
  const calls = [];
  const fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const key = `${init.method ?? 'GET'} ${url.pathname}`;
    calls.push({ key, url, init });
    if (!(key in routes)) return reply(404, { message: `rota sem mock: ${key}` });
    const entry = routes[key];
    const result = typeof entry === 'function' ? await entry(url, init) : entry;
    // Cada chamada recebe uma cópia: o corpo de uma Response só pode ser lido uma vez
    return result instanceof Response ? result.clone() : reply(200, result);
  });
  vi.stubGlobal('fetch', fetch);
  return { calls, fetch, keys: () => calls.map((call) => call.key) };
}
