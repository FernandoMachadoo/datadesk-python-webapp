import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DELETE_WORD, setupAccountDeletion } from '../js/account.js';
import { ApiError, session } from '../js/api.js';
import { applyDemoBanner, REPLACE_SESSION_QUESTION, setupDemoButtons, startDemo } from '../js/demo.js';
import { h } from '../js/dom.js';
import { playPress } from '../js/press.js';
import { createPanel, skeleton } from '../js/states.js';
import { setupTabs } from '../js/tabs.js';
import { countUp, guardFileDrop, setupReveal, setupTheme, setupWakeNotice, toast } from '../js/ui.js';
import { setupUpload } from '../js/upload.js';
import { mockApi, reply, summary } from './helpers/api-mock.js';
import { fakeLocation, mountPage, stubBrowser, text } from './helpers/dom.js';

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});
afterEach(() => vi.useRealTimers());

const pageShowFromCache = () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));

describe('demonstração', () => {
  const setup = ({ token = null, me, confirm = true } = {}) => ({
    request: vi.fn(async (path) => {
      if (path !== '/auth/me') return { token: 'demo-token', dataset_id: 9, is_demo: true };
      if (me instanceof Error) throw me;
      return me;
    }),
    store: { token, start: vi.fn() },
    confirm: vi.fn(() => confirm),
    navigate: vi.fn(),
  });

  it('sem sessão abre direto, sem perguntar', async () => {
    const deps = setup();
    await expect(startDemo(deps)).resolves.toBe(true);
    expect(deps.confirm).not.toHaveBeenCalled();
    expect(deps.request).toHaveBeenCalledWith('/datasets/demo', { method: 'POST', anonymous: true });
    expect(deps.store.start).toHaveBeenCalledWith('demo-token');
    expect(deps.navigate).toHaveBeenCalledWith('dataset.html?id=9');
  });

  it.each([
    ['sessão de demonstração', { is_demo: true }],
    ['token vencido', new ApiError('x', { status: 401 })],
  ])('substitui sem perguntar: %s', async (_name, me) => {
    const deps = setup({ token: 't', me });
    await startDemo(deps);
    expect(deps.confirm).not.toHaveBeenCalled();
    expect(deps.navigate).toHaveBeenCalled();
  });

  it.each([
    ['conta real', { is_demo: false }],
    ['falha na consulta', new ApiError('x', { status: 500 })],
  ])('pergunta antes de substituir e respeita a recusa: %s', async (_name, me) => {
    const deps = setup({ token: 't', me, confirm: false });
    await expect(startDemo(deps)).resolves.toBe(false);
    expect(deps.confirm).toHaveBeenCalledWith(REPLACE_SESSION_QUESTION);
    expect(deps.store.start).not.toHaveBeenCalled();
    expect(deps.navigate).not.toHaveBeenCalled();
  });

  it('botões mostram o erro, mantêm o foco, ignoram repetição e são reativados pelo histórico', async () => {
    document.body.append(h('button', { 'data-demo': '' }), h('p', { 'data-demo-error': '' }));
    const mock = mockApi({ 'POST /api/datasets/demo': reply(429, { message: 'Calma.' }) });
    setupDemoButtons();
    const button = document.querySelector('button');
    const busy = () => button.getAttribute('aria-disabled') === 'true';
    button.focus();
    button.click();
    button.click();
    expect(busy()).toBe(true);
    await vi.waitFor(() => expect(busy()).toBe(false));
    expect(document.activeElement).toBe(button);
    expect(text('[data-demo-error]')).toBe('Calma.');
    expect(mock.keys()).toEqual(['POST /api/datasets/demo']);
    button.setAttribute('aria-disabled', 'true');
    pageShowFromCache();
    expect(busy()).toBe(false);
  });

  it('botão abre a demonstração', async () => {
    const location = fakeLocation();
    document.body.append(h('button', { 'data-demo': '' }), h('p', { 'data-demo-error': '' }));
    mockApi({ 'POST /api/datasets/demo': { token: 'd', dataset_id: 3, is_demo: true } });
    setupDemoButtons();
    document.querySelector('button').click();
    await vi.waitFor(() => expect(location.assign).toHaveBeenCalledWith('dataset.html?id=3'));
    expect(session.token).toBe('d');
  });

  it('applyDemoBanner mostra só na demonstração', () => {
    expect(() => applyDemoBanner(null)).not.toThrow();
    document.body.append(h('aside', { id: 'demo-banner' }));
    const banner = document.querySelector('aside');
    applyDemoBanner({ is_demo: false });
    expect(banner.hidden).toBe(true);
    applyDemoBanner({ is_demo: true });
    expect(banner.hidden).toBe(false);
  });
});

describe('exclusão de conta', () => {
  const setup = (request = vi.fn(async () => null)) => {
    mountPage('datasets.html');
    const root = document.querySelector('#account');
    // Como na página, para uma conta real; dentro de um bloco escondido nada recebe foco
    root.hidden = false;
    const onDeleted = vi.fn();
    setupAccountDeletion({ root, request, onDeleted });
    const get = (selector) => root.querySelector(selector);
    const type = (value) => {
      get('input').value = value;
      get('input').dispatchEvent(new Event('input'));
    };
    const submit = () => get('form').dispatchEvent(new Event('submit', { cancelable: true }));
    return { get, type, submit, request, onDeleted };
  };

  it('abre com foco no campo e cancela devolvendo o foco', () => {
    const { get } = setup();
    get('[data-account-open]').click();
    expect(get('form').hidden).toBe(false);
    expect(get('[data-account-open]').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(get('input'));
    get('[data-account-cancel]').click();
    expect(get('form').hidden).toBe(true);
    expect(document.activeElement).toBe(get('[data-account-open]'));
  });

  it('só envia com a palavra de confirmação, uma única vez', async () => {
    const { get, type, submit, request, onDeleted } = setup();
    get('[data-account-open]').click();
    type('excl');
    expect(get('[type="submit"]').disabled).toBe(true);
    submit();
    expect(request).not.toHaveBeenCalled();
    type(` ${DELETE_WORD.toLowerCase()} `);
    expect(get('[type="submit"]').disabled).toBe(false);
    submit();
    submit();
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('/auth/me', { method: 'DELETE' });
  });

  it('Esc cancela a confirmação e devolve o foco', () => {
    const { get } = setup();
    get('[data-account-open]').click();
    get('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(get('form').hidden).toBe(true);
    expect(document.activeElement).toBe(get('[data-account-open]'));
  });

  it('não cancela durante o envio; no erro mostra a mensagem e libera o formulário', async () => {
    const { get, type, submit, onDeleted } = setup(vi.fn().mockRejectedValue(new Error('Não deu.')));
    get('[data-account-open]').click();
    type(DELETE_WORD);
    submit();
    get('[data-account-cancel]').click();
    expect(get('form').hidden).toBe(false);
    await vi.waitFor(() => expect(get('.error').textContent).toBe('Não deu.'));
    expect(get('input').disabled).toBe(false);
    expect(document.activeElement).toBe(get('input'));
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

describe('envio de arquivo', () => {
  const setup = (request = vi.fn(async () => summary())) => {
    mountPage('datasets.html');
    const get = (selector) => document.querySelector(selector);
    const onCreated = vi.fn();
    const elements = {
      dropzone: get('#dropzone'),
      input: get('#file-input'),
      pick: get('#pick-file'),
      sample: get('#use-sample'),
      error: get('#upload-error'),
      overlay: get('#progress'),
    };
    elements.dropzone.hidden = false;
    setupUpload({ ...elements, background: [get('main')], request, onCreated });
    const drop = (file) => {
      const event = new Event('drop', { cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { files: file ? [file] : [] } });
      elements.dropzone.dispatchEvent(event);
      return event;
    };
    return { ...elements, request, onCreated, drop, main: get('main') };
  };
  const csv = () => new File(['a\n1'], 'dados.csv', { type: 'text/csv' });

  it('leva o foco à cortina e anuncia o passo em andamento', async () => {
    const { sample, overlay } = setup(vi.fn(() => new Promise(() => {})));
    sample.focus();
    sample.click();
    expect(document.activeElement).toBe(overlay.querySelector('.progress__card'));
    await vi.waitFor(() => expect(text('#announcer')).toBe('Lendo o arquivo'));
    pageShowFromCache();
  });

  it('envia o arquivo solto como multipart "file"', async () => {
    const { drop, request, onCreated, overlay, main } = setup();
    expect(drop(csv()).defaultPrevented).toBe(true);
    expect(overlay.hidden).toBe(false);
    expect(main.hasAttribute('inert')).toBe(true);
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith(7));
    const [path, options] = request.mock.calls[0];
    expect(path).toBe('/datasets');
    expect(options.formData.get('file').name).toBe('dados.csv');
  });

  it('valida antes de enviar', () => {
    const { drop, request, error } = setup();
    drop(new File(['x'], 'foto.png'));
    expect(error.textContent).toMatch(/extensão/);
    drop();
    expect(request).not.toHaveBeenCalled();
  });

  it('usa os dados de exemplo e ignora novo envio enquanto ocupado', async () => {
    const { sample, drop, request, onCreated } = setup();
    sample.click();
    drop(csv());
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(request.mock.calls).toEqual([['/datasets/sample', { method: 'POST' }]]);
  });

  it('em caso de erro fecha a cortina, mostra a mensagem e devolve o foco', async () => {
    const { sample, error, overlay, main } = setup(vi.fn().mockRejectedValue(new Error('Cota atingida.')));
    sample.focus();
    sample.click();
    await vi.waitFor(() => expect(error.textContent).toBe('Cota atingida.'));
    expect(overlay.hidden).toBe(true);
    expect(main.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(sample);
  });

  it('avança os passos sem concluir o último antes da resposta; o histórico reabre limpo', () => {
    vi.useFakeTimers();
    const { sample, overlay } = setup(vi.fn(() => new Promise(() => {})));
    sample.click();
    vi.advanceTimersByTime(10_000);
    const steps = [...overlay.querySelectorAll('li')];
    expect(steps.at(-1).className).toBe('is-active');
    expect(steps.slice(0, -1).every((step) => step.classList.contains('is-done'))).toBe(true);
    pageShowFromCache();
    expect(overlay.hidden).toBe(true);
    expect(sample.disabled).toBe(false);
  });

  it('aceita o seletor de arquivo e destaca a área ao arrastar', async () => {
    const { pick, input, dropzone, onCreated } = setup();
    const click = vi.spyOn(input, 'click').mockImplementation(() => {});
    pick.click();
    expect(click).toHaveBeenCalled();
    dropzone.dispatchEvent(new Event('dragover', { cancelable: true }));
    expect(dropzone.classList.contains('is-over')).toBe(true);
    dropzone.dispatchEvent(new Event('dragleave'));
    expect(dropzone.classList.contains('is-over')).toBe(false);
    Object.defineProperty(input, 'files', { value: [csv()], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalled());
  });
});

describe('createPanel', () => {
  const setup = (options) => {
    const root = h('section', {}, h('div', { 'data-state': '' }), h('div', { 'data-content': '', hidden: '' }));
    document.body.append(root);
    const [state, content] = root.children;
    return { root, state, content, panel: createPanel(root, options) };
  };

  it('vai do esqueleto ao conteúdo', async () => {
    const render = vi.fn();
    const { root, state, content, panel } = setup({ load: async () => [1], render });
    const pending = panel.reload();
    expect(root.getAttribute('aria-busy')).toBe('true');
    expect(state.querySelector('[role="status"]').textContent).toBe('Carregando…');
    await pending;
    expect([content.hidden, state.children.length, root.hasAttribute('aria-busy')]).toEqual([false, 0, false]);
    expect(render).toHaveBeenCalledWith([1]);
    const again = panel.reload();
    expect(content.hidden).toBe(false);
    await again;
  });

  it('mostra o estado vazio', async () => {
    const render = vi.fn();
    const { state, content, panel } = setup({ load: async () => [], isEmpty: (v) => !v.length, emptyMessage: 'Vazio.', render });
    await panel.reload();
    expect([state.textContent, content.hidden]).toEqual(['Vazio.', true]);
    expect(render).not.toHaveBeenCalled();
  });

  it('mostra o erro e permite tentar de novo', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('Fora do ar.')).mockResolvedValue('ok');
    const { state, content, panel } = setup({ load, render: () => {}, errorExtra: () => h('a', { href: '#' }, 'voltar') });
    await panel.reload();
    expect(state.querySelector('[role="alert"]').textContent).toBe('Fora do ar.Tentar de novovoltar');
    state.querySelector('button').click();
    await vi.waitFor(() => expect(content.hidden).toBe(false));
  });

  it('tentar de novo leva o foco ao novo botão e, ao dar certo, ao título', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('a')).mockRejectedValueOnce(new Error('b')).mockResolvedValue('ok');
    const { root, state, content, panel } = setup({ load, render: () => {} });
    root.prepend(h('h2', {}, 'Seção'));
    await panel.reload();
    const first = state.querySelector('button');
    first.click();
    await vi.waitFor(() => expect(state.querySelector('button')).not.toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(state.querySelector('button')));
    state.querySelector('button').click();
    await vi.waitFor(() => expect(content.hidden).toBe(false));
    expect(document.activeElement).toBe(root.querySelector('h2'));
  });

  it('só anuncia a recarga pedida pela pessoa, inclusive o resultado vazio', async () => {
    const { panel } = setup({ load: async () => [], isEmpty: (v) => !v.length, emptyMessage: 'Vazio.', render: () => {} });
    // Relógio falso: intervalos deixados por outros testes não interferem no anúncio
    vi.useFakeTimers();
    await panel.reload();
    expect(document.querySelector('#announcer')).toBeNull();
    await panel.reload(new Event('change'));
    vi.advanceTimersByTime(100);
    expect(text('#announcer')).toBe('Vazio.');
  });

  it('sem possibilidade de repetir não oferece o botão', async () => {
    const { state, panel } = setup({ load: () => Promise.reject(new Error('Sumiu.')), render: () => {}, canRetry: () => false });
    await panel.reload();
    expect(state.querySelector('button')).toBeNull();
  });

  it('descarta a resposta fora de ordem', async () => {
    const resolvers = [];
    const render = vi.fn();
    const { panel } = setup({ load: () => new Promise((resolve) => resolvers.push(resolve)), render });
    const first = panel.reload();
    const second = panel.reload();
    resolvers[1]('novo');
    resolvers[0]('velho');
    await Promise.all([first, second]);
    expect(render.mock.calls).toEqual([['novo']]);
  });

  it('usa mensagem genérica quando a falha não é um Error', async () => {
    const { state, panel } = setup({ load: () => Promise.reject('texto'), render: () => {} });
    await panel.reload();
    expect(state.textContent).toContain('Não foi possível concluir');
  });

  it('skeleton respeita a quantidade', () => {
    expect(skeleton('cards', 2).querySelectorAll('.skeleton')).toHaveLength(2);
  });
});

describe('abas', () => {
  it('navega com setas, Home e End mantendo uma só parada de tabulação', () => {
    mountPage('entrar.html');
    const onSelect = vi.fn();
    const [login, register] = document.querySelectorAll('[role="tab"]');
    const panel = document.querySelector('#auth-panel');
    setupTabs(document.querySelector('[role="tablist"]'), panel, onSelect);
    const press = (tab, key) => tab.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));

    press(login, 'ArrowLeft');
    expect(document.activeElement).toBe(register);
    expect([login.tabIndex, register.tabIndex, register.getAttribute('aria-selected')]).toEqual([-1, 0, 'true']);
    expect(panel.getAttribute('aria-labelledby')).toBe('tab-register');
    press(register, 'ArrowRight');
    expect(document.activeElement).toBe(login);
    press(login, 'End');
    expect(document.activeElement).toBe(register);
    press(register, 'Home');
    expect(document.activeElement).toBe(login);
    expect(press(login, 'a')).toBe(true);
    register.click();
    expect(onSelect).toHaveBeenLastCalledWith(register);
  });
});

describe('cena da capa', () => {
  const setup = () => [h('div', {}), h('span', {})];

  it('sem animação chega ao relatório pronto sem esperar', async () => {
    const [body, status] = setup();
    const wait = vi.fn();
    await playPress(body, status, { animate: false, wait });
    expect(wait).not.toHaveBeenCalled();
    expect(status.textContent).toBe('pronto');
    expect(body.querySelectorAll('tbody tr')).toHaveLength(7);
    expect(body.querySelectorAll('.story-bar')).toHaveLength(4);
  });

  it('animada passa pelas etapas em ordem e reinicia ao repetir', async () => {
    const [body, status] = setup();
    const stages = new Set();
    const wait = vi.fn(async () => stages.add(status.textContent));
    await playPress(body, status, { wait });
    expect([...stages]).toEqual(['lendo', 'classificando', 'escrevendo']);
    await playPress(body, status, { wait });
    expect(body.querySelectorAll('table')).toHaveLength(1);
  });
});

describe('ui', () => {
  it('alterna o tema e guarda a escolha', () => {
    document.documentElement.dataset.theme = 'light';
    document.body.append(h('button', { 'data-theme-toggle': '' }));
    setupTheme();
    const button = document.querySelector('button');
    expect(button.getAttribute('aria-label')).toBe('Usar tema escuro');
    button.click();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('datadesk.theme')).toBe('dark');
    expect(button.getAttribute('aria-label')).toBe('Usar tema claro');
    button.click();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('revela tudo quando não há IntersectionObserver', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    document.body.append(h('p', { class: 'reveal' }));
    setupReveal();
    expect(document.querySelector('p').classList.contains('is-visible')).toBe(true);
    expect(document.documentElement.dataset.ready).toBe('true');
  });

  it('countUp termina no valor exato', () => {
    stubBrowser({ reducedMotion: false });
    vi.useFakeTimers();
    const element = h('dd', {});
    countUp(element, 10, (value) => String(Math.round(value)));
    expect(element.textContent).toBe('0');
    vi.advanceTimersByTime(2000);
    expect(element.textContent).toBe('10');
  });

  it('toast some sozinho e o aviso de servidor lento aparece e sai', () => {
    vi.useFakeTimers();
    toast('Feito');
    expect(text('.toast')).toBe('Feito');
    vi.advanceTimersByTime(100);
    expect(text('#announcer')).toBe('Feito');
    vi.advanceTimersByTime(4000);
    expect(document.querySelector('.toast')).toBeNull();
    let notify;
    setupWakeNotice({ subscribe: (listener) => (notify = listener) });
    notify(true);
    expect(text('.wake')).toMatch(/acordando/);
    notify(false);
    expect(text('.wake')).toBe('');
  });

  it('impede o navegador de abrir arquivo solto fora da área', () => {
    const target = document.implementation.createHTMLDocument();
    guardFileDrop(target);
    const fire = (type, types) => {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { types } });
      target.dispatchEvent(event);
      return event;
    };
    expect(fire('dragover', ['Files']).defaultPrevented).toBe(true);
    expect(fire('drop', ['Files']).defaultPrevented).toBe(true);
    expect(fire('drop', ['text/plain']).defaultPrevented).toBe(false);
  });
});
