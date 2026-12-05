import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../js/api.js';
import { h } from '../js/dom.js';
import {
  columnSummary,
  histogramNote,
  parseDatasetId,
  preferredMetric,
  renderColumns,
  renderFigures,
  renderFindings,
  renderPreview,
} from '../js/report-view.js';
import { datasetCard, focusAfterRemoval, removeDataset } from '../js/shelf.js';
import { analyses, detail, summary } from './helpers/api-mock.js';
import { stubBrowser } from './helpers/dom.js';

beforeEach(() => document.body.replaceChildren());

describe('report-view', () => {
  it('parseDatasetId só aceita dígitos', () => {
    expect(parseDatasetId('42')).toBe('42');
    for (const value of [null, '', '1/../2', 'abc', '-1', '1'.repeat(11)]) expect(parseDatasetId(value)).toBeNull();
  });

  it('histogramNote explica a cauda', () => {
    expect(histogramNote(0)).toMatch(/mediana/);
    expect(histogramNote(1)).toMatch(/O maior valor está somado/);
    expect(histogramNote(1500)).toMatch(/Os 1\.500 maiores estão somados/);
  });

  it('preferredMetric prioriza nomes de dinheiro', () => {
    expect(preferredMetric([{ name: 'qtd' }, { name: 'Valor total' }])).toBe('Valor total');
    expect(preferredMetric([{ name: 'qtd' }])).toBe('qtd');
    expect(preferredMetric([])).toBeUndefined();
  });

  it('columnSummary cobre número, data, categoria e vazio', () => {
    const [date, category, number] = detail().profile.columns;
    expect(columnSummary(number)).toBe('mín. 1 · média 40 · máx. 100');
    expect(columnSummary(date)).toBe('02/01/2025 a 07/08/2025');
    expect(columnSummary(category)).toBe('Sul (500)');
    expect(columnSummary({})).toBe('—');
  });

  it('renderiza indicadores, achados, colunas e amostra', () => {
    stubBrowser();
    const list = h('dl', {});
    renderFigures(list, detail());
    expect(list.textContent).toBe('Linhas1.200Colunas4Preenchimento98,5%Linhas duplicadas3');

    const findings = h('ol', {});
    renderFindings(findings, analyses.insights);
    expect(findings.querySelectorAll('li')).toHaveLength(2);
    expect(findings.querySelectorAll('.marker')).toHaveLength(1);

    const body = h('tbody', {});
    renderColumns(body, detail().profile.columns);
    expect(body.rows).toHaveLength(4);
    expect(body.rows[1].textContent).toContain('Categoria2 (0,2%)');

    const table = h('table', {});
    renderPreview(table, analyses.preview, new Set(['data']));
    expect([...table.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(['07/08/2025', '—', '1234,5']);
  });
});

describe('shelf', () => {
  const mountShelf = () => {
    const root = h('div', {}, h('div', { 'data-state': '' }), h('ul', {}));
    const fallback = h('button', {}, 'enviar');
    const error = h('p', {});
    document.body.append(root, fallback, error);
    const list = root.querySelector('ul');
    const fill = (ids) => list.replaceChildren(...ids.map((id, index) => datasetCard(summary({ id }), index)));
    return { root, fallback, error, fill };
  };

  it('datasetCard liga ao relatório e só oferece excluir com onRemove', () => {
    const onRemove = vi.fn();
    const card = datasetCard(summary(), 2, { onRemove });
    expect(card.querySelector('a').getAttribute('href')).toBe('dataset.html?id=7');
    expect(card.textContent).toContain('1.200 linhas · 4 colunas');
    const button = card.querySelector('button');
    expect(button.getAttribute('aria-label')).toBe('Excluir Vendas');
    button.click();
    expect(onRemove).toHaveBeenCalledWith(summary(), 2);
    expect(datasetCard(summary(), 0).querySelector('button')).toBeNull();
  });

  it('focusAfterRemoval escolhe retry, vizinho ou reserva', () => {
    const { root, fallback, fill } = mountShelf();
    focusAfterRemoval(root, 0, fallback);
    expect(document.activeElement).toBe(fallback);
    fill([1, 2]);
    focusAfterRemoval(root, 5, fallback);
    expect(document.activeElement.getAttribute('href')).toBe('dataset.html?id=2');
    root.querySelector('[data-state]').append(h('button', {}, 'Tentar de novo'));
    focusAfterRemoval(root, 0, fallback);
    expect(document.activeElement.textContent).toBe('Tentar de novo');
  });

  const run = async ({ confirm = true, failure } = {}) => {
    const shelf = mountShelf();
    const deps = {
      request: vi.fn(async () => {
        if (failure) throw failure;
        return null;
      }),
      reload: vi.fn(async () => shelf.fill([2])),
      notify: vi.fn(),
      confirm: vi.fn(() => confirm),
    };
    await removeDataset({ dataset: summary(), index: 0, root: shelf.root, fallback: shelf.fallback, error: shelf.error, ...deps });
    return { ...shelf, ...deps };
  };

  it('não exclui sem confirmação', async () => {
    const { request, reload } = await run({ confirm: false });
    expect(request).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('exclui, avisa, recarrega e move o foco', async () => {
    const { request, notify, error } = await run();
    expect(request).toHaveBeenCalledWith('/datasets/7', { method: 'DELETE' });
    expect(notify).toHaveBeenCalledWith('Arquivo excluído');
    expect(error.hidden).toBe(true);
    expect(document.activeElement.getAttribute('href')).toBe('dataset.html?id=2');
  });

  it('404 mostra o erro e atualiza a lista; outros erros não recarregam', async () => {
    const gone = await run({ failure: new ApiError('Não encontrado.', { status: 404 }) });
    expect(gone.error.textContent).toBe('Não encontrado.');
    expect(gone.reload).toHaveBeenCalled();
    const broken = await run({ failure: new ApiError('Falhou.', { status: 500 }) });
    expect(broken.reload).not.toHaveBeenCalled();
    expect(broken.notify).not.toHaveBeenCalled();
  });
});
