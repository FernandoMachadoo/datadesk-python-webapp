import { breakable, h, showMessage } from './dom.js';
import { formatDate, formatNumber } from './format.js';

/**
 * @param {{ id: number, name: string, row_count: number, column_count: number, completeness_pct: number, created_at: string }} dataset
 * @param {number} index
 * @param {{ onRemove?: ((dataset: any, index: number) => void) | null }} [options] sem onRemove (demo) não há botão de excluir
 */
export function datasetCard(dataset, index, { onRemove = null } = {}) {
  const fill = h('i', {});
  fill.style.width = `${dataset.completeness_pct}%`;
  const remove = onRemove
    ? h(
        'button',
        { class: 'btn btn--link', type: 'button', 'aria-label': `Excluir ${dataset.name}`, onClick: () => onRemove(dataset, index) },
        'Excluir',
      )
    : null;
  const item = h(
    'li',
    { class: 'dataset-card reveal' },
    h('h2', {}, h('a', { href: `dataset.html?id=${dataset.id}`, title: dataset.name }, ...breakable(dataset.name))),
    h('p', { class: 'dataset-card__meta' }, `${formatNumber(dataset.row_count)} linhas · ${formatNumber(dataset.column_count)} colunas`),
    h('div', { class: 'meter', 'aria-hidden': 'true' }, fill),
    h(
      'div',
      { class: 'dataset-card__foot' },
      h('span', { class: 'muted' }, `${formatNumber(dataset.completeness_pct)}% preenchido · ${formatDate(dataset.created_at)}`),
      remove,
    ),
  );
  item.style.setProperty('--i', String(index));
  return item;
}

/**
 * O botão que tinha o foco some junto com o cartão: leva o foco ao vizinho,
 * ao "Tentar de novo" (se a lista não recarregou) ou ao destino reserva.
 * @param {HTMLElement} root bloco da estante, com [data-state] e a lista
 * @param {number} index posição do cartão removido
 * @param {HTMLElement} fallback
 */
export function focusAfterRemoval(root, index, fallback) {
  const retry = /** @type {HTMLElement | null} */ (root.querySelector('[data-state] button'));
  const links = /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('.dataset-card h2 a'));
  const neighbor = links[Math.min(index, links.length - 1)];
  (retry ?? neighbor ?? fallback).focus();
}

/**
 * @param {{
 *   dataset: { id: number, name: string }, index: number, root: HTMLElement, fallback: HTMLElement, error: HTMLElement,
 *   request: (path: string, options: { method: string }) => Promise<unknown>,
 *   reload: () => Promise<void>,
 *   notify: (message: string) => void,
 *   confirm?: (message: string) => boolean,
 * }} options
 */
export async function removeDataset({ dataset, index, root, fallback, error, request, reload, notify, confirm = (message) => window.confirm(message) }) {
  if (!confirm(`Excluir "${dataset.name}"? Esta ação não pode ser desfeita.`)) return;
  showMessage(error, null);
  try {
    await request(`/datasets/${dataset.id}`, { method: 'DELETE' });
    notify('Arquivo excluído');
  } catch (err) {
    const failure = /** @type {Error & { status?: number }} */ (err);
    showMessage(error, failure.message);
    // 404: o arquivo já não existe (excluído em outra aba), então a lista está desatualizada
    if (failure.status !== 404) return;
  }
  await reload();
  focusAfterRemoval(root, index, fallback);
}
