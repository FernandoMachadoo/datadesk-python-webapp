// Páginas principais: o HTML real + o módulo de entrada, com a API simulada conforme o contrato.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { analyses, demoUser, detail, mockApi, reply, summary, user } from './helpers/api-mock.js';
import { fakeLocation, mountPage, stubBrowser, text } from './helpers/dom.js';

const $ = (selector) => document.querySelector(selector);
const health = { 'GET /health': { status: 'ok' } };

beforeEach(() => {
  // Cada página é um carregamento novo: os módulos executam de novo no import
  vi.resetModules();
  localStorage.clear();
  stubBrowser();
});

describe('capa', () => {
  it('monta a data e a cena pronta, e confirma a conta excluída', async () => {
    mountPage('index.html');
    fakeLocation('?conta=excluida');
    const replaceState = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    const mock = mockApi(health);
    await import('../js/landing-page.js');
    await vi.waitFor(() => expect(text('#press-status')).toBe('pronto'));
    expect(text('#today')).toMatch(/\d{4}/);
    expect($('#press-replay').hidden).toBe(true);
    expect(text('.toast')).toMatch(/excluídos/);
    expect(replaceState).toHaveBeenCalled();
    expect(mock.keys()).toContain('GET /health');
  });
});

describe('entrada', () => {
  const open = async (search = '', routes = {}) => {
    mountPage('entrar.html');
    const location = fakeLocation(search);
    const mock = mockApi({ ...health, ...routes });
    await import('../js/auth-page.js');
    const fill = (values) => Object.entries(values).forEach(([name, value]) => ($(`[name="${name}"]`).value = value));
    const submit = () => $('#auth-form').dispatchEvent(new Event('submit', { cancelable: true }));
    return { location, mock, fill, submit };
  };
  const credentials = { email: 'ana@example.com', password: 'a'.repeat(10) };

  it('abre no cadastro pela URL e valida antes de chamar a API', async () => {
    const { mock, submit } = await open('?modo=cadastro');
    expect($('#name-field').hidden).toBe(false);
    expect(text('#auth-submit')).toBe('Criar conta');
    expect($('#session-note').hidden).toBe(true);
    submit();
    expect(text('#auth-error')).toMatch(/nome/);
    expect(mock.keys()).toEqual(['GET /health']);
    $('#tab-login').click();
    expect($('#name-field').hidden).toBe(true);
    expect($('#auth-error').hidden).toBe(true);
  });

  it('liga o erro ao campo, foca-o e limpa ao digitar ou trocar de aba', async () => {
    const { fill, submit } = await open('?modo=cadastro');
    const name = $('[name="name"]');
    const password = $('[name="password"]');
    expect(name.required).toBe(true);
    expect(password.getAttribute('aria-describedby')).toBe('register-note');
    submit();
    expect(document.activeElement).toBe(name);
    expect([name.getAttribute('aria-invalid'), name.getAttribute('aria-describedby')]).toEqual(['true', 'auth-error register-note']);
    name.dispatchEvent(new Event('input'));
    expect(name.hasAttribute('aria-invalid')).toBe(false);
    fill({ name: 'Ana' });
    submit();
    expect($('[name="email"]').getAttribute('aria-invalid')).toBe('true');
    $('#tab-login').click();
    expect(document.querySelectorAll('[aria-invalid], [aria-describedby]')).toHaveLength(0);
    expect(name.required).toBe(false);
  });

  it('faz login, guarda o token e vai para os dados', async () => {
    const { location, mock, fill, submit } = await open('?sessao=expirada', { 'POST /api/auth/login': { token: 'tk', user } });
    expect($('#session-note').hidden).toBe(false);
    fill({ ...credentials, email: ` ${credentials.email} ` });
    submit();
    await vi.waitFor(() => expect(location.href).toBe('datasets.html'));
    expect(localStorage.getItem('datadesk.token')).toBe('tk');
    const call = mock.calls.find((item) => item.key === 'POST /api/auth/login');
    expect(JSON.parse(call.init.body)).toEqual(credentials);
  });

  it('mostra o erro do cadastro e reabilita o botão', async () => {
    const { fill, submit } = await open('?modo=cadastro', { 'POST /api/auth/register': reply(409, { message: 'E-mail já cadastrado.' }) });
    fill({ name: 'Ana', ...credentials });
    submit();
    await vi.waitFor(() => expect(text('#auth-error')).toBe('E-mail já cadastrado.'));
    expect($('#auth-submit').disabled).toBe(false);
  });

  it('quem já tem conta é levado aos dados', async () => {
    localStorage.setItem('datadesk.token', 't');
    const { location } = await open('', { 'GET /api/auth/me': user });
    await vi.waitFor(() => expect(location.replace).toHaveBeenCalledWith('datasets.html'));
  });

  it('visitante da demonstração permanece, com o aviso', async () => {
    localStorage.setItem('datadesk.token', 't');
    const { location } = await open('', { 'GET /api/auth/me': demoUser });
    await vi.waitFor(() => expect($('#demo-banner').hidden).toBe(false));
    expect(location.replace).not.toHaveBeenCalled();
  });

  it('descarta token vencido', async () => {
    localStorage.setItem('datadesk.token', 't');
    await open('', { 'GET /api/auth/me': reply(401, {}) });
    await vi.waitFor(() => expect(localStorage.getItem('datadesk.token')).toBeNull());
  });
});

describe('meus dados', () => {
  const open = async (routes) => {
    mountPage('datasets.html');
    const location = fakeLocation();
    const mock = mockApi({ ...health, ...routes });
    await import('../js/datasets-page.js');
    return { location, mock };
  };

  it('sem sessão redireciona e não chama a API', async () => {
    const { location, mock } = await open({});
    expect(location.href).toBe('entrar.html');
    expect(mock.calls).toHaveLength(0);
  });

  it('lista os arquivos, exclui com confirmação e sai', async () => {
    localStorage.setItem('datadesk.token', 't');
    let list = [summary()];
    vi.stubGlobal('confirm', () => true);
    const { location, mock } = await open({
      'GET /api/auth/me': user,
      'GET /api/datasets': () => list,
      'DELETE /api/datasets/7': () => {
        list = [];
        return reply(204);
      },
    });
    await vi.waitFor(() => expect(document.querySelectorAll('.dataset-card')).toHaveLength(1));
    expect(text('#user-name')).toBe('Ana');
    expect($('#dropzone').hidden).toBe(false);
    expect($('#account').hidden).toBe(false);
    $('.dataset-card button').click();
    await vi.waitFor(() => expect(document.activeElement).toBe($('#pick-file')));
    expect($('#empty-state').hidden).toBe(false);
    expect(mock.keys()).toContain('DELETE /api/datasets/7');
    $('#logout').click();
    expect([localStorage.getItem('datadesk.token'), location.href]).toEqual([null, 'entrar.html']);
  });

  it('envio e exclusão de conta navegam', async () => {
    localStorage.setItem('datadesk.token', 't');
    const { location } = await open({
      'GET /api/auth/me': user,
      'GET /api/datasets': [],
      'POST /api/datasets/sample': reply(201, summary({ id: 11 })),
      'DELETE /api/auth/me': reply(204),
    });
    await vi.waitFor(() => expect($('#account').hidden).toBe(false));
    $('#use-sample').click();
    await vi.waitFor(() => expect(location.assign).toHaveBeenCalledWith('dataset.html?id=11'));
    $('[data-account-open]').click();
    $('#account input').value = 'EXCLUIR';
    $('#account form').dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(location.replace).toHaveBeenCalledWith('index.html?conta=excluida'));
    expect(localStorage.getItem('datadesk.token')).toBeNull();
  });

  it('na demonstração fica somente leitura', async () => {
    localStorage.setItem('datadesk.token', 't');
    await open({ 'GET /api/auth/me': demoUser, 'GET /api/datasets': [summary()] });
    await vi.waitFor(() => expect(text('#page-title')).toBe('Dados da demonstração'));
    expect(document.title).toBe('Dados da demonstração · DataDesk');
    expect($('#dropzone').hidden).toBe(true);
    expect($('#account').hidden).toBe(true);
    expect($('#demo-banner').hidden).toBe(false);
    expect($('.dataset-card button')).toBeNull();
  });
});

describe('relatório', () => {
  const routes = (columns) => ({
    ...health,
    'GET /api/auth/me': user,
    'GET /api/datasets/7': detail(columns),
    'GET /api/datasets/7/insights': analyses.insights,
    'GET /api/datasets/7/aggregate': analyses.aggregate,
    'GET /api/datasets/7/timeseries': analyses.timeseries,
    'GET /api/datasets/7/histogram': analyses.histogram,
    'GET /api/datasets/7/correlations': analyses.correlations,
    'GET /api/datasets/7/preview': analyses.preview,
  });
  const open = async (search, table = routes()) => {
    localStorage.setItem('datadesk.token', 't');
    mountPage('dataset.html');
    const location = fakeLocation(search);
    const mock = mockApi(table);
    await import('../js/dataset-page.js');
    return { location, mock };
  };
  const query = (mock, path) => mock.calls.filter((call) => call.url.pathname === path).at(-1)?.url.search;

  it('monta todas as seções e consulta com os parâmetros do contrato', async () => {
    const { mock } = await open('?id=7');
    await vi.waitFor(() => {
      expect(document.querySelectorAll('#findings li')).toHaveLength(2);
      expect(document.querySelectorAll('#bars li')).toHaveLength(2);
      expect($('#line-chart svg')).not.toBeNull();
      expect($('#histogram svg')).not.toBeNull();
      expect($('#heat table')).not.toBeNull();
      expect($('#preview tbody tr')).not.toBeNull();
    });
    expect(text('#title')).toBe('Vendas');
    expect(document.title).toBe('Vendas · DataDesk');
    expect([$('#print').disabled, $('#print').hidden]).toEqual([false, false]);
    expect([...document.querySelectorAll('#preview th.num')].length).toBeGreaterThan(0);
    expect($('#line-table td:first-child').classList.contains('num')).toBe(false);
    await vi.waitFor(() => expect(text('#announcer')).toBe('Relatório carregado: Vendas'));
    expect(document.querySelectorAll('#toc a')).toHaveLength(7);
    expect(text('#hist-note')).toMatch(/Os 2 maiores/);
    expect(query(mock, '/api/datasets/7/aggregate')).toBe('?group_by=regiao&op=sum&metric=receita');
    expect(query(mock, '/api/datasets/7/timeseries')).toBe('?date=data&metric=receita&op=sum');
    expect(query(mock, '/api/datasets/7/histogram')).toBe('?column=receita');

    $('#agg-op').value = 'count';
    $('#agg-op').dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(query(mock, '/api/datasets/7/aggregate')).toBe('?group_by=regiao&op=count'));
    expect($('#agg-metric').disabled).toBe(true);
  });

  it('sem colunas numéricas oferece só contagem e esconde o resto', async () => {
    const { mock } = await open('?id=7', routes([detail().profile.columns[1]]));
    await vi.waitFor(() => expect(document.querySelectorAll('#bars li')).toHaveLength(2));
    expect($('#agg-op').value).toBe('count');
    for (const id of ['evolucao', 'distribuicao', 'correlacoes']) expect($(`#${id}`).hidden).toBe(true);
    expect(mock.keys().some((key) => /timeseries|histogram|correlations/.test(key))).toBe(false);
  });

  it('falha numa análise fica restrita à seção', async () => {
    await open('?id=7', { ...routes(), 'GET /api/datasets/7/insights': reply(500, {}) });
    await vi.waitFor(() => expect(text('#achados [data-state]')).toMatch(/indisponível/));
    expect(text('#title')).toBe('Vendas');
  });

  it('relatório inexistente mostra o erro e o caminho de volta', async () => {
    await open('?id=99', {
      ...health,
      'GET /api/auth/me': user,
      'GET /api/datasets/99': reply(404, { message: 'Conjunto de dados não encontrado.' }),
    });
    await vi.waitFor(() => expect(text('#report > [data-state]')).toContain('Conjunto de dados não encontrado.'));
    expect(text('#title')).toBe('Não foi possível abrir');
    expect(document.title).toBe('Não foi possível abrir · DataDesk');
    expect($('#print').hidden).toBe(true);
    expect($('#report > [data-state] button')).toBeNull();
    expect($('#report > [data-state] a.btn--primary').getAttribute('href')).toBe('datasets.html');
  });

  it('id inválido não chega à API', async () => {
    const { mock } = await open('?id=../me', health);
    expect(text('#title')).toBe('Relatório não informado');
    expect(document.title).toBe('Relatório não informado · DataDesk');
    expect(mock.keys()).toEqual(['GET /health']);
  });
});

it('páginas de texto não acordam a API', async () => {
  mountPage('privacidade.html');
  const mock = mockApi({});
  await import('../js/static-page.js');
  expect(mock.calls).toHaveLength(0);
});
