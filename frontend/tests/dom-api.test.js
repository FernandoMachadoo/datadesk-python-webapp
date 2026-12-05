import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api, ApiError, apiUrl, pingHealth, requireSession, session } from '../js/api.js';
import { $, h, prefersReducedMotion, showMessage } from '../js/dom.js';
import { mockApi, reply, user } from './helpers/api-mock.js';
import { fakeLocation } from './helpers/dom.js';

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

describe('dom', () => {
  it('h aplica classe, atributos, eventos e ignora filhos nulos', () => {
    const onClick = vi.fn();
    const button = h('button', { class: 'btn', type: 'button', onClick }, 'Ok', null, undefined);
    button.click();
    expect(button.outerHTML).toBe('<button class="btn" type="button">Ok</button>');
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('conteúdo do usuário entra como texto, nunca como HTML', () => {
    const cell = h('td', {}, '<img src=x onerror=alert(1)>');
    expect(cell.children).toHaveLength(0);
    expect(cell.textContent).toContain('<img');
  });

  it('$ busca e showMessage mostra ou esconde', () => {
    document.body.append(h('p', { id: 'erro' }));
    showMessage($('#erro'), 'falhou');
    expect([$('#erro').textContent, $('#erro').hidden]).toEqual(['falhou', false]);
    showMessage($('#erro'), null);
    expect([$('#erro').textContent, $('#erro').hidden]).toEqual(['', true]);
  });

  it('prefersReducedMotion lê a preferência e tolera navegador sem matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(false);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(prefersReducedMotion()).toBe(true);
  });
});

describe('api', () => {
  it('envia o token e o JSON para <base>/api', async () => {
    session.start('token-teste');
    const mock = mockApi({ 'POST /api/auth/login': { token: 't', user } });
    await api('/auth/login', { method: 'POST', json: { email: 'a@b' } });
    expect(apiUrl('/x')).toBe('/api/x');
    expect(mock.calls[0].init.headers).toEqual({ Authorization: 'Bearer token-teste', 'Content-Type': 'application/json' });
    expect(mock.calls[0].init.body).toBe('{"email":"a@b"}');
  });

  it('anonymous não envia o token e 204 devolve null', async () => {
    session.start('token-teste');
    const mock = mockApi({ 'DELETE /api/auth/me': reply(204) });
    await expect(api('/auth/me', { method: 'DELETE', anonymous: true })).resolves.toBeNull();
    expect(mock.calls[0].init.headers).toEqual({});
  });

  it('usa a mensagem da API no erro', async () => {
    mockApi({ 'GET /api/datasets/1': reply(404, { message: 'Conjunto de dados não encontrado.' }) });
    await expect(api('/datasets/1')).rejects.toMatchObject({ name: 'ApiError', status: 404, message: 'Conjunto de dados não encontrado.' });
  });

  it('429 informa quando tentar de novo', async () => {
    mockApi({ 'GET /api/datasets': reply(429, { message: 'Muitas tentativas.' }, { 'Retry-After': '30' }) });
    await expect(api('/datasets')).rejects.toMatchObject({ retryAfter: 30, message: 'Muitas tentativas. Tente de novo em 30 s.' });
  });

  it.each([
    [500, /indisponível/],
    [400, /Não foi possível concluir/],
    [200, /indisponível/],
  ])('resposta %i sem JSON vira mensagem legível', async (status, message) => {
    mockApi({ 'GET /api/datasets': () => new Response('<html>', { status }) });
    await expect(api('/datasets')).rejects.toThrow(message);
  });

  it('falha de rede vira ApiError, mas o cancelamento é repassado', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('rede')));
    await expect(api('/datasets')).rejects.toBeInstanceOf(ApiError);
    const controller = new AbortController();
    controller.abort();
    await expect(api('/datasets', { signal: controller.signal })).rejects.toBeInstanceOf(TypeError);
  });

  it('401 encerra a sessão atual', async () => {
    const location = fakeLocation();
    session.start('velho');
    mockApi({ 'GET /api/datasets': reply(401, { message: 'Sessão inválida.' }) });
    await expect(api('/datasets')).rejects.toThrow('Sessão inválida.');
    expect(session.token).toBeNull();
    expect(location.href).toBe('entrar.html?sessao=expirada');
  });

  it('401 preserva a sessão com keepSession ou se o token já mudou', async () => {
    session.start('velho');
    mockApi({ 'GET /api/auth/me': reply(401, {}) });
    await expect(api('/auth/me', { keepSession: true })).rejects.toThrow();
    expect(session.token).toBe('velho');

    mockApi({
      'GET /api/auth/me': () => {
        session.start('novo');
        return reply(401, {});
      },
    });
    await expect(api('/auth/me')).rejects.toThrow();
    expect(session.token).toBe('novo');
  });

  it('pingHealth chama /health e ignora falhas', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('x'));
    vi.stubGlobal('fetch', fetch);
    await expect(pingHealth()).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith('/health');
  });
});

describe('session', () => {
  it('requireSession redireciona só sem token', () => {
    const location = fakeLocation();
    expect(requireSession()).toBe(false);
    expect(location.href).toBe('entrar.html');
    session.start('t');
    expect(requireSession()).toBe(true);
  });

  it('end limpa e leva à entrada', () => {
    const location = fakeLocation();
    session.start('t');
    session.end();
    expect([session.token, location.href]).toEqual([null, 'entrar.html']);
  });

  it('com armazenamento bloqueado avisa no início e não quebra no resto', () => {
    const blocked = () => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked, clear() {} });
    expect(session.token).toBeNull();
    expect(() => session.clear()).not.toThrow();
    expect(() => session.start('t')).toThrow(/armazenamento/);
  });
});
