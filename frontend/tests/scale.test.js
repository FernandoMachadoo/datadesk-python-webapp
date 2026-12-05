import { describe, expect, it } from 'vitest';

import { barGeometry, correlationStrength, fillMonths, nextIndex, niceDomain, segments } from '../js/scale.js';

describe('niceDomain', () => {
  it('inclui o zero e usa passos redondos', () => {
    expect(niceDomain([13, 87])).toEqual({ min: 0, max: 100, ticks: [0, 25, 50, 75, 100] });
  });

  it('cobre negativos', () => {
    const { min, max, ticks } = niceDomain([-30, 70]);
    expect(min).toBeLessThanOrEqual(-30);
    expect(max).toBeGreaterThanOrEqual(70);
    expect(ticks).toContain(0);
  });

  it('não degenera com série vazia, nula ou só zeros', () => {
    for (const values of [[], [null], [0, 0]]) {
      const { min, max } = niceDomain(values);
      expect([min, max]).toEqual([0, 1]);
    }
  });

  it('usa passos inteiros para contagens', () => {
    expect(niceDomain([2], 4, { integer: true }).ticks).toEqual([0, 1, 2]);
  });

  it('não expõe resíduo de ponto flutuante', () => {
    expect(niceDomain([0.3]).ticks).toEqual([0, 0.1, 0.2, 0.3]);
  });
});

describe('barGeometry', () => {
  it('mede barras positivas a partir da esquerda', () => {
    const { zero, hasNegative, bars } = barGeometry([50, 100]);
    expect(zero).toBeCloseTo(0);
    expect(hasNegative).toBe(false);
    expect(bars.map((bar) => bar.width)).toEqual([50, 100]);
  });

  it('faz negativos crescerem para a esquerda do zero', () => {
    const { zero, bars } = barGeometry([-25, 75, null]);
    expect(zero).toBe(25);
    expect(bars[0]).toMatchObject({ start: 0, width: 25, negative: true });
    expect(bars[1]).toMatchObject({ start: 25, width: 75, negative: false });
    expect(bars[2]).toMatchObject({ width: 0, empty: true });
  });

  it('aceita tudo zero', () => {
    expect(barGeometry([0, 0]).bars.every((bar) => bar.width === 0 && !bar.empty)).toBe(true);
  });
});

describe('fillMonths', () => {
  it('insere meses ausentes como nulos, atravessando o ano', () => {
    expect(
      fillMonths([
        { period: '2024-11', value: 1 },
        { period: '2025-02', value: 2 },
      ]),
    ).toEqual([
      { period: '2024-11', value: 1 },
      { period: '2024-12', value: null },
      { period: '2025-01', value: null },
      { period: '2025-02', value: 2 },
    ]);
  });

  it('devolve a série original quando não há o que preencher ou não é seguro', () => {
    const point = (period) => ({ period, value: 1 });
    const cases = [
      [point('2025-01')],
      [point('2025-01'), point('2025-02')],
      [point('x'), point('y')],
      [point('0001-01'), point('2025-01')],
    ];
    for (const series of cases) expect(fillMonths(series)).toBe(series);
  });
});

it('segments separa trechos contínuos', () => {
  expect(segments([1, 2, null, 3, null, null, 4])).toEqual([[0, 1], [3], [6]]);
  expect(segments([null])).toEqual([]);
});

describe('nextIndex', () => {
  it.each([
    ['ArrowLeft', 4],
    ['ArrowDown', 4],
    ['ArrowRight', 6],
    ['ArrowUp', 6],
    ['PageDown', 0],
    ['PageUp', 15],
    ['Home', 0],
    ['End', 19],
  ])('%s', (key, expected) => expect(nextIndex(key, 5, 20)).toBe(expected));

  it('não passa das pontas e ignora outras teclas', () => {
    expect(nextIndex('ArrowLeft', 0, 3)).toBe(0);
    expect(nextIndex('ArrowRight', 2, 3)).toBe(2);
    expect(nextIndex('Tab', 1, 3)).toBeNull();
  });
});

it('correlationStrength limita a 50%', () => {
  expect([-1, 0.5, 0, 3].map(correlationStrength)).toEqual([50, 25, 0, 50]);
});
