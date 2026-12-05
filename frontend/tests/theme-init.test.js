import { beforeEach, describe, expect, it, vi } from 'vitest';

const root = document.documentElement;
const run = () => import('../js/theme-init.js');

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  delete root.dataset.ready;
  root.className = '';
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
});

describe('theme-init', () => {
  it('prefere a escolha guardada à do sistema', async () => {
    localStorage.setItem('datadesk.theme', 'light');
    await run();
    expect(root.dataset.theme).toBe('light');
  });

  it('segue o sistema e devolve o conteúdo se os módulos não carregarem', async () => {
    await run();
    expect(root.dataset.theme).toBe('dark');
    expect(root.classList.contains('js')).toBe(true);
    window.dispatchEvent(new Event('load'));
    expect(root.classList.contains('js')).toBe(false);
  });

  it('com armazenamento bloqueado fica no tema claro', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('bloqueado');
      },
      clear() {},
    });
    await run();
    expect(root.dataset.theme).toBe('light');
  });
});
