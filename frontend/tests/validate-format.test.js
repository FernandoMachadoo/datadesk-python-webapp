import { describe, expect, it } from 'vitest';

import { formatCompact, formatDate, formatIsoDate, formatMonth, formatNumber, formatPlainNumber } from '../js/format.js';
import { LIMITS, MAX_UPLOAD_BYTES, validateCredentials, validateCsvFile } from '../js/validate.js';

describe('validateCsvFile', () => {
  it('aceita .csv em qualquer caixa, até o limite', () => {
    expect(validateCsvFile({ name: 'a.CSV', size: MAX_UPLOAD_BYTES })).toBeNull();
  });

  it.each([
    [{ name: 'a.xlsx', size: 1 }, /extensão/],
    [{ name: 'a.csv', size: 0 }, /vazio/],
    [{ name: 'a.csv', size: MAX_UPLOAD_BYTES + 1 }, /2 MB/],
  ])('recusa %o', (file, message) => expect(validateCsvFile(file)).toMatch(message));
});

describe('validateCredentials', () => {
  const valid = { name: 'Ana', email: ' ana@example.com ', password: 'a'.repeat(8) };

  it('aceita cadastro e login válidos', () => {
    expect(validateCredentials('register', valid)).toBeNull();
    expect(validateCredentials('login', { email: valid.email, password: 'x' })).toBeNull();
  });

  it.each([
    [{ name: ' a ' }, /pelo menos 2/],
    [{ name: 'a'.repeat(LIMITS.nameMax + 1) }, /no máximo 120/],
    [{ email: 'sem-arroba' }, /e-mail/],
    [{ email: `${'a'.repeat(250)}@b.co` }, /e-mail/],
    [{ password: '' }, /Informe sua senha/],
    [{ password: 'a'.repeat(7) }, /pelo menos 8/],
    [{ password: 'a'.repeat(129) }, /no máximo 128/],
  ])('recusa cadastro com %o', (change, message) => {
    const problem = validateCredentials('register', { ...valid, ...change });
    expect(problem.message).toMatch(message);
    expect(problem.field).toBe(Object.keys(change)[0]);
  });

  it('trata campos ausentes', () => {
    expect(validateCredentials('login', {})).toMatchObject({ field: 'email', message: expect.stringMatching(/e-mail/) });
  });
});

describe('format', () => {
  it('usa pt-BR e travessão para vazios', () => {
    expect(formatNumber(1234.567)).toBe('1.234,57');
    expect(formatPlainNumber(2024.5)).toBe('2024,5');
    expect([formatNumber(null), formatNumber(undefined), formatCompact(null)]).toEqual(['—', '—', '—']);
    expect(formatCompact(1500)).toMatch(/^1,5\smil$/);
  });

  it('formata datas sem deslocar o dia', () => {
    expect(formatIsoDate('2025-08-07')).toBe('07/08/2025');
    expect(formatIsoDate('abc')).toBe('abc');
    expect(formatDate('2025-08-07T15:00:00+00:00')).toMatch(/2025/);
    expect(formatDate('nada')).toBe('—');
  });

  it('formata o mês e preserva o que não reconhece', () => {
    expect(formatMonth('2025-08')).toBe('ago/2025');
    expect([formatMonth('2025-13'), formatMonth('2025')]).toEqual(['2025-13', '2025']);
  });
});
