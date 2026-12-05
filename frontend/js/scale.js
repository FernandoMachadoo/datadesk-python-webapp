/** Matemática dos gráficos, separada do desenho para poder ser testada. */

const MAX_FILLED_MONTHS = 600;
const NICE_STEPS = [1, 2, 2.5, 5, 10];

const tidy = (/** @type {number} */ value) => Number(value.toPrecision(12));

/**
 * Eixo com passos "redondos" que sempre inclui o zero.
 * @param {(number | null)[]} values
 * @param {number} [count] número aproximado de intervalos
 * @param {{ integer?: boolean }} [options] integer: passos inteiros, para contagens
 */
export function niceDomain(values, count = 4, { integer = false } = {}) {
  const known = /** @type {number[]} */ (values.filter((value) => value !== null && Number.isFinite(value)));
  const low = Math.min(0, ...known);
  let high = Math.max(0, ...known);
  if (low === high) high = low + 1;

  const raw = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const nice = (NICE_STEPS.find((candidate) => candidate * magnitude >= raw) ?? 10) * magnitude;
  const step = integer ? Math.max(1, Math.ceil(nice)) : nice;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  const ticks = [];
  for (let index = first; index <= last; index += 1) ticks.push(tidy(index * step));
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}

/**
 * Barras horizontais a partir de uma linha de base no zero (negativos crescem para a esquerda).
 * Posições em porcentagem da trilha; valor nulo não gera barra.
 * @param {(number | null)[]} values
 */
export function barGeometry(values) {
  const known = /** @type {number[]} */ (values.filter((value) => value !== null));
  const low = Math.min(0, ...known);
  const high = Math.max(0, ...known);
  const span = high - low || 1;
  const zero = (-low / span) * 100;
  return {
    zero,
    hasNegative: low < 0,
    bars: values.map((value) => {
      if (value === null) return { start: zero, width: 0, negative: false, empty: true };
      const width = (Math.abs(value) / span) * 100;
      return { start: value < 0 ? zero - width : zero, width, negative: value < 0, empty: false };
    }),
  };
}

/**
 * Insere como nulos os meses sem registro, para a linha não ligar meses distantes como vizinhos.
 * @param {{ period: string, value: number | null }[]} points em ordem crescente, período "AAAA-MM"
 * @returns {{ period: string, value: number | null }[]}
 */
export function fillMonths(points) {
  if (points.length < 2) return points;
  const toIndex = (/** @type {string} */ period) => {
    const match = /^(\d{4})-(\d{2})$/.exec(period);
    return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : NaN;
  };
  const first = toIndex(points[0].period);
  const total = toIndex(points[points.length - 1].period) - first + 1;
  if (!Number.isFinite(total) || total <= points.length || total > MAX_FILLED_MONTHS) return points;

  const known = new Map(points.map((point) => [point.period, point.value]));
  return Array.from({ length: total }, (_, offset) => {
    const index = first + offset;
    const period = `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
    return { period, value: known.get(period) ?? null };
  });
}

/**
 * Trechos contínuos (índices) de uma série com lacunas.
 * @param {(number | null)[]} values
 */
export function segments(values) {
  /** @type {number[][]} */
  const found = [];
  /** @type {number[]} */
  let current = [];
  values.forEach((value, index) => {
    if (value === null) {
      if (current.length) found.push(current);
      current = [];
    } else {
      current.push(index);
    }
  });
  if (current.length) found.push(current);
  return found;
}

/**
 * Navegação por teclado entre os pontos de um gráfico.
 * @param {string} key
 * @param {number} current
 * @param {number} length
 * @returns {number | null} null se a tecla não navega
 */
export function nextIndex(key, current, length) {
  const clamp = (/** @type {number} */ index) => Math.max(0, Math.min(length - 1, index));
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return clamp(current - 1);
    case 'ArrowRight':
    case 'ArrowUp':
      return clamp(current + 1);
    case 'PageDown':
      return clamp(current - 10);
    case 'PageUp':
      return clamp(current + 10);
    case 'Home':
      return 0;
    case 'End':
      return clamp(length - 1);
    default:
      return null;
  }
}

/**
 * Intensidade (0 a 50%) da cor de uma correlação. O teto mantém o texto legível (AA) nos dois temas.
 * @param {number} value
 */
export function correlationStrength(value) {
  return Math.round(Math.min(Math.abs(value), 1) * 50);
}
