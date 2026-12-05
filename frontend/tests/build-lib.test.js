// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { configSource, injectConnectPolicy, normalizeApiUrl } from '../scripts/build-lib.mjs';
import { readPage } from './helpers/dom.js';

describe('normalizeApiUrl', () => {
  it.each([
    [undefined, ''],
    ['  ', ''],
    ['https://api.example.com/', 'https://api.example.com'],
    ['https://api.example.com/api/', 'https://api.example.com'],
    ['http://localhost:5000/base/api', 'http://localhost:5000/base'],
  ])('%o vira %o', (input, expected) => expect(normalizeApiUrl(input)).toBe(expected));

  it.each(['api.example.com', 'ftp://example.com', 'https://u:p@example.com', 'https://example.com?a=1', 'https://example.com#x'])(
    'recusa %s',
    (input) => expect(() => normalizeApiUrl(input)).toThrow(/API_URL/),
  );
});

it('configSource gera um módulo com a URL escapada', () => {
  expect(configSource('https://a.example.com')).toContain('export const API_URL = "https://a.example.com";');
});

describe('injectConnectPolicy', () => {
  it.each(['index.html', 'entrar.html', 'datasets.html', 'dataset.html', 'privacidade.html', '404.html'])('aceita %s', (page) => {
    const html = injectConnectPolicy(readPage(page), 'https://a.example.com/base');
    expect(html).toContain(`content="connect-src 'self' https://a.example.com"`);
  });

  it('restringe à própria origem sem API externa e exige o marcador', () => {
    expect(injectConnectPolicy('<meta charset="utf-8" />', '')).toContain(`connect-src 'self'"`);
    expect(() => injectConnectPolicy('<html></html>', '')).toThrow(/charset/);
  });
});
