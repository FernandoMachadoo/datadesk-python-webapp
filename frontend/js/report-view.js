import { h } from './dom.js';
import { formatIsoDate, formatNumber, formatPlainNumber } from './format.js';
import { countUp } from './ui.js';

/** @type {Record<string, string>} */
export const TYPE_LABELS = { number: 'Número', date: 'Data', category: 'Categoria', text: 'Texto' };
const METRIC_HINTS = ['receita', 'faturamento', 'vendas', 'valor', 'total', 'revenue', 'sales', 'amount'];

/**
 * @param {string | null} value parâmetro ?id= da URL
 * @returns {string | null} só dígitos: nada além disso entra no caminho da API
 */
export const parseDatasetId = (value) => (value && /^\d{1,10}$/.test(value) ? value : null);

/** @param {number} above quantos valores extremos foram somados à última faixa */
export function histogramNote(above) {
  if (!above) return 'Como os valores se espalham, com a mediana marcada.';
  const tail = above === 1 ? 'O maior valor está somado' : `Os ${formatNumber(above)} maiores estão somados`;
  return `Como os valores se espalham. ${tail} na última faixa.`;
}

/** @param {{ name: string }[]} numbers */
export function preferredMetric(numbers) {
  for (const hint of METRIC_HINTS) {
    const match = numbers.find((column) => column.name.toLowerCase().includes(hint));
    if (match) return match.name;
  }
  return numbers[0]?.name;
}

/** @param {any} column coluna de `profile.columns` */
export function columnSummary(column) {
  if (column.stats) {
    const { min, max, mean } = column.stats;
    return `mín. ${formatNumber(min)} · média ${formatNumber(mean)} · máx. ${formatNumber(max)}`;
  }
  if (column.range) return `${formatIsoDate(column.range.start)} a ${formatIsoDate(column.range.end)}`;
  return (column.top ?? []).map((/** @type {any} */ item) => `${item.value} (${formatNumber(item.count)})`).join(', ') || '—';
}

/**
 * @param {HTMLElement} list
 * @param {any} dataset
 */
export function renderFigures(list, dataset) {
  const { profile } = dataset;
  const integer = (/** @type {number} */ value) => formatNumber(Math.round(value));
  /** @type {[string, number, (value: number) => string][]} */
  const figures = [
    ['Linhas', dataset.row_count, integer],
    ['Colunas', dataset.column_count, integer],
    ['Preenchimento', profile.completeness_pct, (value) => `${formatNumber(value)}%`],
    ['Linhas duplicadas', profile.duplicate_rows, integer],
  ];
  list.replaceChildren(
    ...figures.map(([label, value, format]) => {
      const number = h('dd', {});
      countUp(number, value, format);
      return h('div', {}, h('dt', {}, label), number);
    }),
  );
}

/**
 * O primeiro achado é a manchete do relatório.
 * @param {HTMLElement} list
 * @param {{ headline: string, detail: string }[]} findings
 */
export function renderFindings(list, findings) {
  list.replaceChildren(
    ...findings.map((finding, index) => {
      const title = index === 0 ? h('span', { class: 'marker' }, finding.headline) : finding.headline;
      const item = h('li', { class: 'reveal' }, h('h3', {}, title), h('p', {}, finding.detail));
      item.style.setProperty('--i', String(index % 2));
      return item;
    }),
  );
}

/**
 * @param {HTMLElement} body
 * @param {any[]} columns
 */
export function renderColumns(body, columns) {
  body.replaceChildren(
    ...columns.map((column) =>
      h(
        'tr',
        {},
        h('th', { scope: 'row' }, column.name),
        h('td', {}, h('span', { class: 'tag' }, TYPE_LABELS[column.type] ?? column.type)),
        h('td', { class: 'num' }, `${formatNumber(column.missing)} (${formatNumber(column.missing_pct)}%)`),
        h('td', { class: 'num' }, formatNumber(column.unique)),
        h('td', { class: 'muted' }, columnSummary(column)),
      ),
    ),
  );
}

/**
 * @param {HTMLElement} table
 * @param {string[]} headers
 * @param {string[][]} rows
 * @param {Set<number>} [numeric] índices das colunas numéricas, alinhadas à direita
 */
export function renderTable(table, headers, rows, numeric = new Set()) {
  /** @returns {Record<string, string>} */
  const align = (/** @type {number} */ index) => (numeric.has(index) ? { class: 'num' } : {});
  table.replaceChildren(
    h('thead', {}, h('tr', {}, ...headers.map((header, index) => h('th', { scope: 'col', ...align(index) }, header)))),
    h('tbody', {}, ...rows.map((row) => h('tr', {}, ...row.map((cell, index) => h('td', align(index), cell))))),
  );
}

/**
 * @param {HTMLElement} table
 * @param {{ columns: string[], rows: unknown[][] }} preview
 * @param {Set<string>} dateColumns
 */
export function renderPreview(table, { columns, rows }, dateColumns) {
  // Numérica é a coluna cujos valores preenchidos são todos números
  const numeric = columns.flatMap((_, index) => {
    const filled = rows.map((row) => row[index]).filter((cell) => cell !== null);
    return filled.length && filled.every((cell) => typeof cell === 'number') ? [index] : [];
  });
  renderTable(
    table,
    columns,
    rows.map((row) =>
      row.map((cell, index) => {
        if (cell === null) return '—';
        if (dateColumns.has(columns[index])) return formatIsoDate(String(cell));
        return typeof cell === 'number' ? formatPlainNumber(cell) : String(cell);
      }),
    ),
    new Set(numeric),
  );
}
