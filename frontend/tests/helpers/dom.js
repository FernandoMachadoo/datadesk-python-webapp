import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';

export const readPage = (name) => readFileSync(resolve(process.cwd(), name), 'utf8');

/** Coloca o <body> real da página no documento, sem executar os scripts. */
export function mountPage(name) {
  const parsed = new DOMParser().parseFromString(readPage(name), 'text/html');
  parsed.querySelectorAll('script').forEach((script) => script.remove());
  document.body.replaceWith(document.importNode(parsed.body, true));
}

/** O jsdom não navega: troca window.location por um objeto observável. */
export function fakeLocation(search = '') {
  const location = { href: `http://localhost/${search}`, search, pathname: '/', assign: vi.fn(), replace: vi.fn(), reload: vi.fn() };
  vi.stubGlobal('location', location);
  return location;
}

/** APIs de layout que o jsdom não implementa. */
export function stubBrowser({ reducedMotion = true } = {}) {
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

export const text = (selector) => document.querySelector(selector)?.textContent ?? '';
