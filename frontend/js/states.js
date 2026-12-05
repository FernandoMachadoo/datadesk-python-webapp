import { h } from './dom.js';
import { latestOnly } from './latest.js';
import { announce } from './ui.js';

/**
 * Blocos cinzas no formato do conteúdo que está por vir.
 * @param {'lines' | 'cards' | 'chart' | 'figures'} [kind]
 * @param {number} [count]
 */
export function skeleton(kind = 'lines', count = 3) {
  return h(
    'div',
    { class: `skeleton-group skeleton-group--${kind}`, role: 'status' },
    h('span', { class: 'sr-only' }, 'Carregando…'),
    ...Array.from({ length: count }, () => h('div', { class: 'skeleton', 'aria-hidden': 'true' })),
  );
}

/**
 * @param {string} message
 * @param {((event: Event) => void) | null} onRetry nulo quando repetir não adianta
 * @param {Node | null} [extra]
 */
export function errorState(message, onRetry, extra = null) {
  const retry = onRetry ? h('button', { class: 'btn btn--small', type: 'button', onClick: onRetry }, 'Tentar de novo') : null;
  return h('div', { class: 'state state--error', role: 'alert' }, h('p', {}, message), h('div', { class: 'state__actions' }, retry, extra));
}

/** @param {string} message */
export function emptyState(message) {
  return h('div', { class: 'state' }, h('p', {}, message));
}

/**
 * Controla carregando / erro / vazio / pronto de um bloco com [data-state] e [data-content].
 * Respostas fora de ordem são descartadas.
 * @template T
 * @param {HTMLElement} root
 * @param {{
 *   load: (signal: AbortSignal) => Promise<T>,
 *   render: (value: T) => void,
 *   placeholder?: () => Node,
 *   isEmpty?: (value: T) => boolean,
 *   emptyMessage?: string,
 *   errorExtra?: (error: any) => Node | null,
 *   canRetry?: (error: any) => boolean,
 * }} options
 */
export function createPanel(root, { load, render, placeholder = () => skeleton(), isEmpty, emptyMessage = 'Nada para mostrar.', errorExtra, canRetry = () => true }) {
  const state = /** @type {HTMLElement} */ (root.querySelector('[data-state]'));
  const content = /** @type {HTMLElement} */ (root.querySelector('[data-content]'));
  const run = latestOnly();
  let loaded = false;

  /** @param {Node | null} node */
  const show = (node) => {
    state.replaceChildren(...(node ? [node] : []));
    content.hidden = node !== null;
  };

  /** O botão some com o erro: o foco vai ao título e, se falhar de novo, ao novo botão. */
  async function retry(/** @type {Event} */ event) {
    const title = /** @type {HTMLElement} */ (root.querySelector('h1, h2') ?? root.closest('main')?.querySelector('h1') ?? root);
    title.tabIndex = -1;
    title.focus();
    await reload(event);
    /** @type {HTMLElement | null} */ (state.querySelector('.state--error button, .state--error a'))?.focus();
  }

  /**
   * @param {Event} [trigger] presente quando a pessoa pediu a recarga: só então ela é anunciada
   * @returns {Promise<void>}
   */
  async function reload(trigger) {
    const asked = trigger instanceof Event;
    if (asked) announce('Atualizando');
    // Na primeira carga mostra o esqueleto; depois mantém o conteúdo anterior esmaecido
    if (!loaded) show(placeholder());
    root.setAttribute('aria-busy', 'true');
    try {
      const result = await run(load);
      if (!('value' in result)) return;
      root.removeAttribute('aria-busy');
      if (isEmpty?.(result.value)) {
        loaded = false;
        show(emptyState(emptyMessage));
        if (asked) announce(emptyMessage);
        return;
      }
      loaded = true;
      // Visível antes de desenhar, para os gráficos medirem a largura real
      show(null);
      // Antes de desenhar: um anúncio mais específico do render prevalece
      if (asked) announce('Atualizado');
      render(result.value);
    } catch (error) {
      root.removeAttribute('aria-busy');
      loaded = false;
      const message = error instanceof Error ? error.message : 'Não foi possível concluir a operação.';
      // O alerta do erro já é anunciado sozinho
      if (asked) announce('');
      show(errorState(message, canRetry(error) ? retry : null, errorExtra?.(error) ?? null));
    }
  }

  return { reload };
}
