import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderBars, renderCorrelations, renderHistogram, renderLine } from '../js/charts.js';
import { analyses } from './helpers/api-mock.js';

let container;
beforeEach(() => {
  container = document.createElement('div');
  document.body.replaceChildren(container);
});

const key = (element, name) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
};
const frame = () => container.querySelector('.chart__frame');
const live = () => container.querySelector('[aria-live]').textContent;

describe('renderBars', () => {
  it('desenha rótulo, valor e barra; nulo fica sem barra', () => {
    renderBars(container, [
      { label: 'Sul', value: 100 },
      { label: 'Norte', value: null },
    ]);
    const items = container.querySelectorAll('li');
    expect(items[0].textContent).toBe('Sul100');
    expect(items[0].querySelector('.bars__fill').style.width).toBe('100%');
    expect(items[1].textContent).toBe('Norte—');
    expect(items[1].querySelector('.bars__fill')).toBeNull();
    expect(container.querySelector('.bars__zero')).toBeNull();
  });

  it('marca negativos e a linha do zero', () => {
    renderBars(container, [
      { label: 'a', value: -1 },
      { label: 'b', value: 1 },
    ]);
    expect(container.querySelectorAll('.bars__fill--negative')).toHaveLength(1);
    expect(container.querySelectorAll('.bars__zero')).toHaveLength(2);
  });
});

describe('renderLine', () => {
  it('informa quando não há dados', () => {
    renderLine(container, [{ period: '2025-01', value: null }]);
    expect(container.textContent).toBe('Sem dados para o período.');
  });

  it('não liga meses separados por lacuna e rotula o grupo', () => {
    renderLine(container, analyses.timeseries, 'Receita');
    expect(container.querySelectorAll('.plot__point')).toHaveLength(2);
    expect(container.querySelector('.plot__line')).toBeNull();
    expect(frame().getAttribute('aria-label')).toMatch(/^Receita\. Use as setas/);
    expect(container.querySelector('svg').getAttribute('aria-hidden')).toBe('true');
  });

  it('anuncia os valores pelo teclado, inclusive a lacuna, e Esc limpa', () => {
    renderLine(container, analyses.timeseries);
    frame().focus();
    expect(live()).toBe('mar/2025: 30');
    expect(key(frame(), 'ArrowLeft').defaultPrevented).toBe(true);
    expect(live()).toBe('fev/2025: sem registro');
    key(frame(), 'Home');
    expect(live()).toBe('jan/2025: 10');
    expect(container.querySelector('.tooltip').classList.contains('is-visible')).toBe(true);
    key(frame(), 'Escape');
    expect(live()).toBe('');
    expect(key(frame(), 'Tab').defaultPrevented).toBe(false);
  });

  it('Esc fecha a dica aberta pelo ponteiro, sem o gráfico ter o foco', () => {
    renderLine(container, analyses.timeseries);
    container.querySelector('svg').dispatchEvent(new MouseEvent('pointermove', { clientX: 0 }));
    key(document.body, 'Escape');
    expect(container.querySelector('.tooltip').classList.contains('is-visible')).toBe(false);
  });

  it.each([324, 880])('com %i px rotula o primeiro, o último e ao menos um mês do meio', (width) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
    const series = Array.from({ length: 12 }, (_, index) => ({ period: `2025-${String(index + 1).padStart(2, '0')}`, value: index }));
    renderLine(container, series);
    const labels = [...container.querySelectorAll('.plot__label')].map((label) => label.textContent).filter((label) => label.includes('/'));
    expect(labels.length).toBeGreaterThanOrEqual(3);
    expect([labels[0], labels.at(-1)]).toEqual(['jan/2025', 'dez/2025']);
  });

  it('responde ao ponteiro', () => {
    renderLine(container, analyses.timeseries);
    const plot = container.querySelector('svg');
    plot.dispatchEvent(new MouseEvent('pointermove', { clientX: 0 }));
    expect(container.querySelector('.tooltip strong').textContent).toBe('10');
    plot.dispatchEvent(new MouseEvent('pointerleave'));
    expect(container.querySelector('.tooltip').classList.contains('is-visible')).toBe(false);
  });

  it('ao mudar a largura redesenha mantendo o foco e o ponto selecionado', () => {
    let width = 600;
    let resize;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    renderLine(container, analyses.timeseries);
    frame().focus();
    key(frame(), 'Home');
    const before = frame();
    resize();
    expect(frame()).toBe(before);
    width = 400;
    resize();
    expect(frame()).not.toBe(before);
    expect(document.activeElement).toBe(frame());
    expect(frame().dataset.index).toBe('0');
    expect(container.querySelector('svg').getAttribute('viewBox')).toBe('0 0 400 280');
  });
});

describe('renderHistogram', () => {
  it('desenha as faixas, a mediana e anuncia a contagem', () => {
    renderHistogram(container, analyses.histogram);
    expect(container.querySelectorAll('.plot__bar')).toHaveLength(2);
    expect(container.querySelector('.plot__marker')).not.toBeNull();
    frame().focus();
    expect(live()).toBe('de 0 a 50: 8 registros');
    key(frame(), 'End');
    expect(live()).toBe('de 50 a 100: 4 registros');
    expect(container.querySelectorAll('.plot__bar.is-dim')).toHaveLength(1);
    frame().blur();
    expect(container.querySelectorAll('.plot__bar.is-dim')).toHaveLength(0);
  });

  it('marca a faixa que reúne os extremos e rotula o centro', () => {
    renderHistogram(container, analyses.histogram);
    const labels = [...container.querySelectorAll('.plot__label')].map((label) => label.textContent);
    expect(labels).toEqual(expect.arrayContaining(['0', '50', '100+']));
    expect([...container.querySelectorAll('.plot__bar')].at(-1).classList.contains('plot__bar--tail')).toBe(true);
    renderHistogram(container, { ...analyses.histogram, above: 0 });
    expect(container.querySelector('.plot__bar--tail')).toBeNull();
    expect(container.textContent).not.toContain('100+');
  });

  it('ignora o ponteiro fora das faixas e dispensa mediana nula', () => {
    renderHistogram(container, { column: 'x', median: null, bins: [{ start: 1, end: 1, count: 1 }] });
    expect(container.querySelector('.plot__marker')).toBeNull();
    container.querySelector('svg').dispatchEvent(new MouseEvent('pointerdown', { clientX: 0 }));
    expect(container.querySelector('.tooltip').textContent).toBe('');
    frame().focus();
    expect(live()).toBe('de 1 a 1: 1 registro');
  });
});

describe('renderCorrelations', () => {
  it('monta uma tabela com cabeçalhos de linha e coluna', () => {
    renderCorrelations(container, {
      columns: ['a', 'b'],
      matrix: [
        [1, -0.5],
        [-0.5, null],
      ],
    });
    expect(container.querySelectorAll('th[scope="col"]')).toHaveLength(2);
    expect(container.querySelectorAll('th[scope="row"]')).toHaveLength(2);
    expect([...container.querySelectorAll('.heat__cell')].map((cell) => cell.textContent)).toEqual(['1', '-0,5', '-0,5', '—']);
    expect(container.querySelector('caption').textContent).toMatch(/Correlação/);
  });
});
