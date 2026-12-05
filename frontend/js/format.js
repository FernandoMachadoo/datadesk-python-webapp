const numberFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const plainFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 10, useGrouping: false });
const compactFormat = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' });
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** @param {number | null | undefined} value */
export const formatNumber = (value) => (value === null || value === undefined ? '—' : numberFormat.format(value));

/** Vírgula decimal, sem separador de milhar: um ano ou um código não vira "2.024". @param {number} value */
export const formatPlainNumber = (value) => plainFormat.format(value);

/** @param {number | null | undefined} value */
export const formatCompact = (value) => (value === null || value === undefined ? '—' : compactFormat.format(value));

/** @param {string} value data e hora com fuso, como `created_at` */
export const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dateFormat.format(date);
};

/**
 * "2025-08-07" vira "07/08/2025" sem passar por Date, para o fuso não mudar o dia.
 * @param {string} value
 */
export function formatIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

/**
 * "2025-08" vira "ago/2025".
 * @param {string} period
 */
export function formatMonth(period) {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  const name = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && name ? `${name}/${match[1]}` : period;
}
