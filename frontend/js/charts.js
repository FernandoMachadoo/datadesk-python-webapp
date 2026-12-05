import { breakable, h } from './dom.js';
import { formatCompact, formatMonth, formatNumber } from './format.js';
import { barGeometry, correlationStrength, fillMonths, nextIndex, niceDomain, segments } from './scale.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HEIGHT = 280;
const FALLBACK_WIDTH = 640;
const PAD = { top: 14, right: 14, bottom: 28, left: 62 };
const MONTH_LABEL_GAP = 96;
const MIDDLE_LABEL_MIN_WIDTH = 220;
const KEYBOARD_HINT = 'Use as setas para percorrer os valores.';

/** @type {WeakMap<Element, ResizeObserver>} */
const observers = new WeakMap();
/** @type {WeakMap<Element, () => void>} solta o ouvinte de Esc do desenho anterior */
const dismissers = new WeakMap();

/**
 * @param {string} tag
 * @param {Record<string, string | number>} [attributes]
 * @param {string} [text]
 */
function svg(tag, attributes = {}, text) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text !== undefined) element.textContent = text;
  return /** @type {SVGElement} */ (element);
}

/**
 * Redesenha quando a largura muda. O viewBox cuida dos casos sem redesenho, como a impressão.
 * @param {HTMLElement} container
 * @param {(width: number) => void} draw
 */
function responsive(container, draw) {
  observers.get(container)?.disconnect();
  let lastWidth = container.clientWidth || FALLBACK_WIDTH;
  draw(lastWidth);
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(() => {
    const width = container.clientWidth;
    if (width === lastWidth || width === 0) return;
    lastWidth = width;
    draw(width);
  });
  observer.observe(container);
  observers.set(container, observer);
}

/** @param {number} width */
const createPlot = (width) =>
  svg('svg', { class: 'plot', viewBox: `0 0 ${width} ${HEIGHT}`, 'aria-hidden': 'true', focusable: 'false' });

/**
 * @param {SVGElement} plot
 * @param {number} width
 * @param {{ min: number, max: number, ticks: number[] }} domain
 */
function axis(plot, width, domain) {
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const y = (/** @type {number} */ value) => PAD.top + ((domain.max - value) / (domain.max - domain.min)) * innerHeight;
  for (const value of domain.ticks) {
    plot.append(
      svg('line', { class: value === 0 ? 'plot__zero' : 'plot__grid', x1: PAD.left, x2: width - PAD.right, y1: y(value), y2: y(value) }),
      svg('text', { class: 'plot__label', x: PAD.left - 10, y: y(value) + 4, 'text-anchor': 'end' }, formatCompact(value)),
    );
  }
  return y;
}

/**
 * @param {HTMLElement} tooltip
 * @param {HTMLElement} container
 * @param {number} x posição em unidades do viewBox
 * @param {number} width largura do viewBox
 * @param {string} title
 * @param {string} value
 */
function placeTooltip(tooltip, container, x, width, title, value) {
  tooltip.replaceChildren(h('strong', {}, value), title);
  tooltip.classList.add('is-visible');
  const shown = container.clientWidth || width;
  const room = shown - tooltip.offsetWidth - 8;
  tooltip.style.left = `${Math.max(0, Math.min((x * shown) / width + 12, room))}px`;
  tooltip.style.top = `${PAD.top}px`;
}

/**
 * Envolve o SVG num grupo focável: ponteiro e teclado selecionam o mesmo item,
 * e o teclado anuncia o valor numa região viva.
 * @param {HTMLElement} container
 * @param {SVGElement} plot
 * @param {{
 *   label: string, width: number, count: number, initial: number,
 *   indexAt: (x: number) => number | null,
 *   select: (index: number, tooltip: HTMLElement) => string,
 *   clear: () => void,
 * }} options
 */
function interactive(container, plot, { label, width, count, initial, indexAt, select, clear }) {
  const tooltip = h('div', { class: 'tooltip', 'aria-hidden': 'true' });
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const frame = h('div', { class: 'chart__frame', tabindex: '0', role: 'group', 'aria-label': `${label}. ${KEYBOARD_HINT}` });
  // Um redesenho por mudança de largura troca o grupo: quem navegava por teclado continua onde estava
  const previous = /** @type {HTMLElement | null} */ (container.querySelector('.chart__frame'));
  const hadFocus = previous !== null && previous === document.activeElement;
  let current = hadFocus ? Math.min(Number(previous.dataset.index ?? initial), count - 1) : initial;

  // A dica aberta pelo cursor também fecha com Esc, sem o quadro ter o foco
  const onEscape = (/** @type {KeyboardEvent} */ event) => {
    if (event.key === 'Escape') hide();
  };
  const release = () => document.removeEventListener('keydown', onEscape);
  dismissers.get(container)?.();
  dismissers.set(container, release);

  const show = (/** @type {number} */ index) => {
    current = index;
    frame.dataset.index = String(index);
    document.addEventListener('keydown', onEscape);
    return select(index, tooltip);
  };
  const hide = () => {
    release();
    clear();
    tooltip.classList.remove('is-visible');
    live.textContent = '';
  };
  const point = (/** @type {any} */ event) => {
    const box = plot.getBoundingClientRect();
    const index = indexAt(((event.clientX - box.left) / (box.width || width)) * width);
    if (index !== null) show(index);
  };

  plot.addEventListener('pointermove', point);
  plot.addEventListener('pointerdown', point);
  plot.addEventListener('pointerleave', hide);
  frame.addEventListener('focus', () => {
    live.textContent = show(current);
  });
  frame.addEventListener('blur', hide);
  frame.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
    if (event.key === 'Escape') {
      hide();
      return;
    }
    const index = nextIndex(event.key, current, count);
    if (index === null) return;
    event.preventDefault();
    live.textContent = show(index);
  });

  frame.append(plot);
  container.replaceChildren(frame, tooltip, live);
  if (hadFocus) frame.focus({ preventScroll: true });
}

/**
 * @param {HTMLElement} list
 * @param {{ label: string, value: number | null }[]} items
 */
export function renderBars(list, items) {
  const geometry = barGeometry(items.map((item) => item.value));
  list.replaceChildren(
    ...items.map((item, index) => {
      const bar = geometry.bars[index];
      const track = h('div', { class: 'bars__track', 'aria-hidden': 'true' });
      if (!bar.empty) {
        const fill = h('div', { class: bar.negative ? 'bars__fill bars__fill--negative' : 'bars__fill' });
        fill.style.marginLeft = `${bar.start}%`;
        fill.style.width = `${bar.width}%`;
        fill.style.setProperty('--i', String(index));
        track.append(fill);
      }
      if (geometry.hasNegative) {
        const zero = h('span', { class: 'bars__zero' });
        zero.style.left = `${geometry.zero}%`;
        track.append(zero);
      }
      return h(
        'li',
        {},
        h('span', { class: 'bars__label', title: item.label }, item.label),
        track,
        h('span', { class: 'num' }, formatNumber(item.value)),
      );
    }),
  );
}

/**
 * Índices dos meses rotulados: sempre o primeiro e o último, com os demais distribuídos
 * (ao menos um no meio, mesmo na tela estreita).
 * @param {number} count
 * @param {number} innerWidth
 */
function labelledIndexes(count, innerWidth) {
  if (count < 2) return new Set([0]);
  const stride = Math.max(1, Math.ceil((MONTH_LABEL_GAP * (count - 1)) / innerWidth));
  const intervals = Math.max(Math.floor((count - 1) / stride), Math.min(2, count - 1));
  return new Set(Array.from({ length: intervals + 1 }, (_, step) => Math.round((step * (count - 1)) / intervals)));
}

/**
 * @param {HTMLElement} container
 * @param {{ period: string, value: number | null }[]} series
 * @param {string} [label]
 */
export function renderLine(container, series, label = 'Evolução mensal') {
  const points = fillMonths(series);
  const values = points.map((point) => point.value);
  const runs = segments(values);
  if (runs.length === 0) {
    observers.get(container)?.disconnect();
    container.replaceChildren(h('p', { class: 'muted' }, 'Sem dados para o período.'));
    return;
  }
  const lastRun = runs[runs.length - 1];
  const lastKnown = lastRun[lastRun.length - 1];
  const valueAt = (/** @type {number} */ index) => /** @type {number} */ (values[index]);

  responsive(container, (width) => {
    const innerWidth = width - PAD.left - PAD.right;
    const count = points.length;
    const x = (/** @type {number} */ index) => PAD.left + (count === 1 ? innerWidth / 2 : (index / (count - 1)) * innerWidth);
    const plot = createPlot(width);
    const y = axis(plot, width, niceDomain(values));
    const at = (/** @type {number} */ index) => `${x(index).toFixed(1)} ${y(valueAt(index)).toFixed(1)}`;

    for (const run of runs) {
      if (run.length === 1) {
        plot.append(svg('circle', { class: 'plot__point', r: 3.5, cx: x(run[0]), cy: y(valueAt(run[0])) }));
        continue;
      }
      const line = run.map((index, position) => `${position === 0 ? 'M' : 'L'}${at(index)}`).join(' ');
      const base = y(0).toFixed(1);
      plot.append(
        svg('path', { class: 'plot__area', d: `${line} L${x(run[run.length - 1]).toFixed(1)} ${base} L${x(run[0]).toFixed(1)} ${base} Z` }),
        svg('path', { class: 'plot__line', d: line, pathLength: 1 }),
      );
    }

    const labelled = labelledIndexes(count, innerWidth);
    points.forEach((point, index) => {
      if (!labelled.has(index)) return;
      const anchor = count > 1 && index === 0 ? 'start' : count > 1 && index === count - 1 ? 'end' : 'middle';
      plot.append(svg('text', { class: 'plot__label', x: x(index), y: HEIGHT - 6, 'text-anchor': anchor }, formatMonth(point.period)));
    });

    const cursor = svg('line', { class: 'plot__cursor', y1: PAD.top, y2: HEIGHT - PAD.bottom, visibility: 'hidden' });
    const dot = svg('circle', { class: 'plot__dot', r: 5 });
    const placeDot = (/** @type {number} */ index) => {
      dot.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', String(x(index)));
      dot.setAttribute('cy', String(y(valueAt(index))));
    };
    placeDot(lastKnown);
    plot.append(cursor, dot);

    interactive(container, plot, {
      label,
      width,
      count,
      initial: lastKnown,
      indexAt: (position) => Math.max(0, Math.min(count - 1, Math.round(((position - PAD.left) / innerWidth) * (count - 1)))),
      select: (index, tooltip) => {
        const value = values[index];
        const month = formatMonth(points[index].period);
        const text = value === null ? 'sem registro' : formatNumber(value);
        cursor.setAttribute('x1', String(x(index)));
        cursor.setAttribute('x2', String(x(index)));
        cursor.setAttribute('visibility', 'visible');
        if (value === null) dot.setAttribute('visibility', 'hidden');
        else placeDot(index);
        placeTooltip(tooltip, container, x(index), width, month, text);
        return `${month}: ${text}`;
      },
      clear: () => {
        cursor.setAttribute('visibility', 'hidden');
        placeDot(lastKnown);
      },
    });
  });
}

/**
 * @param {HTMLElement} container
 * @param {{ column: string, median: number | null, above?: number, bins: { start: number | null, end: number | null, count: number }[] }} histogram
 */
export function renderHistogram(container, { bins, median, column, above = 0 }) {
  responsive(container, (width) => {
    const innerWidth = width - PAD.left - PAD.right;
    const slot = innerWidth / bins.length;
    const barWidth = Math.max(1, Math.min(slot - 2, 44));
    const plot = createPlot(width);
    const y = axis(plot, width, niceDomain(bins.map((bin) => bin.count), 4, { integer: true }));

    const columns = bins.map((bin, index) => {
      const rect = svg('rect', {
        class: above && index === bins.length - 1 ? 'plot__bar plot__bar--tail' : 'plot__bar',
        x: PAD.left + index * slot + (slot - barWidth) / 2,
        y: y(bin.count),
        width: barWidth,
        height: Math.max(y(0) - y(bin.count), bin.count ? 2 : 0),
        rx: 3,
      });
      rect.style.setProperty('--i', String(index));
      plot.append(rect);
      return rect;
    });

    const first = bins[0].start ?? 0;
    const end = bins[bins.length - 1].end ?? first;
    if (median !== null) {
      const share = Math.max(0, Math.min(1, (median - first) / (end - first || 1)));
      const medianX = PAD.left + share * innerWidth;
      const flip = medianX > width - 120;
      plot.append(
        svg('line', { class: 'plot__marker', x1: medianX, x2: medianX, y1: PAD.top, y2: y(0) }),
        svg(
          'text',
          { class: 'plot__label plot__label--halo', x: medianX + (flip ? -6 : 6), y: PAD.top + 10, 'text-anchor': flip ? 'end' : 'start' },
          `mediana ${formatCompact(median)}`,
        ),
      );
    }
    plot.append(
      svg('text', { class: 'plot__label', x: PAD.left, y: HEIGHT - 6 }, formatCompact(first)),
      // "+" no fim: a última faixa também reúne o que passa deste valor
      svg('text', { class: 'plot__label', x: width - PAD.right, y: HEIGHT - 6, 'text-anchor': 'end' }, `${formatCompact(end)}${above ? '+' : ''}`),
    );
    if (innerWidth >= MIDDLE_LABEL_MIN_WIDTH && end > first) {
      const x = PAD.left + innerWidth / 2;
      plot.append(svg('text', { class: 'plot__label', x, y: HEIGHT - 6, 'text-anchor': 'middle' }, formatCompact((first + end) / 2)));
    }

    // Toda a altura da faixa responde ao cursor: colunas baixas não são alvos pequenos
    interactive(container, plot, {
      label: `Distribuição de ${column}`,
      width,
      count: bins.length,
      initial: 0,
      indexAt: (position) => {
        const index = Math.floor((position - PAD.left) / slot);
        return index < 0 || index >= bins.length ? null : index;
      },
      select: (index, tooltip) => {
        columns.forEach((rect, position) => rect.classList.toggle('is-dim', position !== index));
        const bin = bins[index];
        const range = `de ${formatNumber(bin.start)} a ${formatNumber(bin.end)}`;
        const total = `${formatNumber(bin.count)} ${bin.count === 1 ? 'registro' : 'registros'}`;
        placeTooltip(tooltip, container, PAD.left + index * slot, width, range, total);
        return `${range}: ${total}`;
      },
      clear: () => columns.forEach((rect) => rect.classList.remove('is-dim')),
    });
  });
}

/**
 * Mapa de calor como tabela de verdade: leitores de tela recebem linha, coluna e valor.
 * @param {HTMLElement} container
 * @param {{ columns: string[], matrix: (number | null)[][] }} correlations
 */
export function renderCorrelations(container, { columns, matrix }) {
  let order = 0;
  const head = h(
    'thead',
    {},
    h('tr', {}, h('td', {}), ...columns.map((name) => h('th', { scope: 'col', title: name }, ...breakable(name)))),
  );
  const body = h(
    'tbody',
    {},
    ...matrix.map((row, rowIndex) =>
      h(
        'tr',
        {},
        h('th', { scope: 'row', title: columns[rowIndex] }, columns[rowIndex]),
        ...row.map((value) => {
          const cell = h('td', { class: 'heat__cell' }, formatNumber(value));
          if (value !== null) {
            const pole = value >= 0 ? 'var(--pos)' : 'var(--neg)';
            cell.style.background = `color-mix(in srgb, ${pole} ${correlationStrength(value)}%, var(--surface-2))`;
          }
          cell.style.setProperty('--i', String(order++));
          return cell;
        }),
      ),
    ),
  );
  const table = h('table', { class: 'heat' }, h('caption', { class: 'sr-only' }, 'Correlação entre as colunas numéricas, de -1 a 1'), head, body);
  // A largura mínima cresce com o número de colunas: na tela estreita a tabela rola em vez de espremer os valores
  table.style.setProperty('--cols', String(columns.length));
  container.replaceChildren(table);
}
