import { api, requireSession } from './api.js';
import { renderBars, renderCorrelations, renderHistogram, renderLine } from './charts.js';
import { applyDemoBanner } from './demo.js';
import { $, breakable, h } from './dom.js';
import { formatDate, formatMonth, formatNumber } from './format.js';
import {
  histogramNote,
  parseDatasetId,
  preferredMetric,
  renderColumns,
  renderFigures,
  renderFindings,
  renderPreview,
  renderTable,
} from './report-view.js';
import { createPanel, errorState, skeleton } from './states.js';
import { announce, setupPage, setupReveal } from './ui.js';

/** @param {string} title título da página e da aba, que precisam concordar */
function setTitle(title) {
  $('#title').replaceChildren(...breakable(title));
  document.title = `${title} · DataDesk`;
}

const backLink = (primary = false) =>
  h('a', primary ? { class: 'btn btn--small btn--primary', href: 'datasets.html' } : { href: 'datasets.html' }, 'Ver meus dados');

const id = parseDatasetId(new URLSearchParams(window.location.search).get('id'));

/**
 * @param {HTMLSelectElement} select
 * @param {{ name: string }[]} columns
 * @param {string} [selected]
 */
function fillSelect(select, columns, selected) {
  select.replaceChildren(...columns.map((column) => h('option', { value: column.name }, column.name)));
  if (selected && columns.some((column) => column.name === selected)) select.value = selected;
}

/**
 * Mostra a seção, liga os seletores e carrega.
 * @param {string} section
 * @param {string[]} selects
 * @param {Parameters<typeof createPanel<any>>[1]} options
 */
function mountPanel(section, selects, options) {
  const root = $(section);
  root.hidden = false;
  const panel = createPanel(root, options);
  selects.forEach((selector) => $(selector).addEventListener('change', panel.reload));
  panel.reload();
}

/** @param {{ name: string }[]} groups @param {{ name: string }[]} numbers */
function mountCategories(groups, numbers) {
  const operation = $('#agg-op');
  fillSelect($('#group-by'), groups);
  fillSelect($('#agg-metric'), numbers, preferredMetric(numbers));
  if (!numbers.length) {
    for (const option of operation.options) option.disabled = option.value !== 'count';
    operation.value = 'count';
  }
  mountPanel('#categorias', ['#group-by', '#agg-metric', '#agg-op'], {
    placeholder: () => skeleton('lines', 6),
    load: (signal) => {
      const op = operation.value;
      $('#agg-metric').disabled = op === 'count';
      const params = new URLSearchParams({ group_by: $('#group-by').value, op });
      if (op !== 'count') params.set('metric', $('#agg-metric').value);
      return api(`/datasets/${id}/aggregate?${params}`, { signal });
    },
    isEmpty: (items) => items.length === 0,
    emptyMessage: 'Não há grupos para somar nesta combinação.',
    render: (items) => renderBars($('#bars'), items),
  });
}

/** @param {{ name: string }[]} dates @param {{ name: string }[]} numbers */
function mountSeries(dates, numbers) {
  fillSelect($('#series-date'), dates);
  fillSelect($('#series-metric'), numbers, preferredMetric(numbers));
  mountPanel('#evolucao', ['#series-date', '#series-metric'], {
    placeholder: () => skeleton('chart', 1),
    load: async (signal) => {
      const metric = $('#series-metric').value;
      const params = new URLSearchParams({ date: $('#series-date').value, metric, op: 'sum' });
      return { metric, points: await api(`/datasets/${id}/timeseries?${params}`, { signal }) };
    },
    isEmpty: ({ points }) => points.length === 0,
    emptyMessage: 'Sem datas preenchidas para montar a evolução.',
    render: ({ metric, points }) => {
      renderLine($('#line-chart'), points, `Evolução mensal de ${metric}`);
      renderTable(
        $('#line-table'),
        ['Mês', 'Valor'],
        points.map((/** @type {any} */ point) => [formatMonth(point.period), formatNumber(point.value)]),
        new Set([1]),
      );
    },
  });
}

/** @param {{ name: string }[]} numbers */
function mountHistogram(numbers) {
  fillSelect($('#hist-column'), numbers, preferredMetric(numbers));
  mountPanel('#distribuicao', ['#hist-column'], {
    placeholder: () => skeleton('chart', 1),
    load: (signal) => api(`/datasets/${id}/histogram?${new URLSearchParams({ column: $('#hist-column').value })}`, { signal }),
    isEmpty: (histogram) => histogram.bins.every((/** @type {any} */ bin) => bin.count === 0),
    emptyMessage: 'Esta coluna não tem valores para distribuir.',
    render: (histogram) => {
      $('#hist-note').textContent = histogramNote(histogram.above);
      renderHistogram($('#histogram'), histogram);
      renderTable(
        $('#hist-table'),
        ['De', 'Até', 'Registros'],
        histogram.bins.map((/** @type {any} */ bin) => [formatNumber(bin.start), formatNumber(bin.end), formatNumber(bin.count)]),
        new Set([0, 1, 2]),
      );
    },
  });
}

/** No celular o índice é horizontal: mantém o item atual à vista sem mexer na rolagem da página. */
function revealInToc(/** @type {HTMLElement} */ link) {
  const list = $('#toc');
  const offset = link.getBoundingClientRect().left - list.getBoundingClientRect().left;
  list.scrollLeft += offset - (list.clientWidth - link.offsetWidth) / 2;
}

function buildToc() {
  const sections = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('[data-toc]')]).filter((section) => !section.hidden);
  const links = sections.map((section) => h('a', { href: `#${section.id}` }, section.dataset.toc));
  $('#toc').replaceChildren(...links.map((link) => h('li', {}, link)));
  $('.toc').hidden = false;

  const mark = (/** @type {string} */ target) =>
    links.forEach((link) => {
      const current = link.getAttribute('href') === `#${target}`;
      link.classList.toggle('is-current', current);
      if (!current) {
        link.removeAttribute('aria-current');
        return;
      }
      link.setAttribute('aria-current', 'location');
      revealInToc(link);
    });
  mark(sections[0]?.id);

  const spy = new IntersectionObserver(
    (entries) => {
      const visible = entries.find((entry) => entry.isIntersecting);
      if (visible) mark(visible.target.id);
    },
    { rootMargin: '-20% 0px -70% 0px' },
  );
  sections.forEach((section) => spy.observe(section));
}

/** @param {any} dataset */
function renderReport(dataset) {
  const { columns } = dataset.profile;
  const ofType = (/** @type {string} */ type) => columns.filter((/** @type {any} */ column) => column.type === type);
  const numbers = ofType('number');
  const groups = ofType('category');
  const dates = ofType('date');
  // Mesmo critério da API: correlação pede ao menos duas colunas numéricas que variem
  const varying = numbers.filter((/** @type {any} */ column) => column.unique > 1);

  setTitle(dataset.name);
  $('#dateline').textContent = `Relatório de dados · enviado em ${formatDate(dataset.created_at)}`;
  $('#print').disabled = false;
  $('#print').hidden = false;
  announce(`Relatório carregado: ${dataset.name}`);
  renderFigures($('#figures'), dataset);
  renderColumns($('#columns'), columns);
  $('#colunas').hidden = false;

  mountPanel('#achados', [], {
    placeholder: () => skeleton('cards', 2),
    load: (signal) => api(`/datasets/${id}/insights`, { signal }),
    isEmpty: (findings) => findings.length === 0,
    emptyMessage: 'Nenhum achado relevante neste arquivo.',
    render: (findings) => {
      renderFindings($('#findings'), findings);
      setupReveal($('#findings'));
    },
  });
  if (groups.length) mountCategories(groups, numbers);
  if (dates.length && numbers.length) mountSeries(dates, numbers);
  if (numbers.length) mountHistogram(numbers);
  if (varying.length >= 2) {
    mountPanel('#correlacoes', [], {
      placeholder: () => skeleton('chart', 1),
      load: (signal) => api(`/datasets/${id}/correlations`, { signal }),
      isEmpty: (correlations) => correlations.columns.length === 0,
      emptyMessage: 'Não há colunas suficientes para comparar.',
      render: (correlations) => renderCorrelations($('#heat'), correlations),
    });
  }
  mountPanel('#amostra', [], {
    placeholder: () => skeleton('lines', 5),
    load: (signal) => api(`/datasets/${id}/preview`, { signal }),
    isEmpty: (preview) => preview.rows.length === 0,
    emptyMessage: 'Nenhuma linha para mostrar.',
    render: (preview) => renderPreview($('#preview'), preview, new Set(dates.map((/** @type {any} */ column) => column.name))),
  });

  buildToc();
}

function init() {
  setupPage();
  $('#print').addEventListener('click', () => window.print());

  if (!id) {
    setTitle('Relatório não informado');
    $('#report [data-state]').replaceChildren(errorState('O endereço não indica qual conjunto de dados abrir.', null, backLink(true)));
    return;
  }

  // O aviso de demonstração é acessório: se falhar, o relatório segue
  api('/auth/me')
    .then(applyDemoBanner)
    .catch(() => undefined);

  createPanel($('#report'), {
    placeholder: () => {
      $('#title').textContent = 'Carregando…';
      document.title = 'Relatório · DataDesk';
      return skeleton('figures', 4);
    },
    load: async (signal) => {
      try {
        return await api(`/datasets/${id}`, { signal });
      } catch (error) {
        if (!signal.aborted) setTitle('Não foi possível abrir');
        throw error;
      }
    },
    render: renderReport,
    // Relatório inexistente: repetir daria o mesmo 404
    canRetry: (error) => error?.status !== 404,
    errorExtra: (error) => backLink(error?.status === 404),
  }).reload();
}

if (requireSession()) init();
