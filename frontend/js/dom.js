/**
 * Cria um elemento. Conteúdo do CSV é entrada do usuário: tudo entra como texto, nunca como innerHTML.
 * @param {string} tag
 * @param {Record<string, any>} [props]
 * @param {...(Node | string | null | undefined)} children
 * @returns {any}
 */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') element.className = value;
    else if (key.startsWith('on')) element.addEventListener(key.slice(2).toLowerCase(), value);
    else element.setAttribute(key, value);
  }
  element.append(.../** @type {(Node | string)[]} */ (children.filter((child) => child !== null && child !== undefined)));
  return element;
}

/**
 * Nome de arquivo com pontos de quebra depois de "_" e "-", para não partir no meio da palavra.
 * @param {string} text
 * @returns {(string | Node)[]}
 */
export const breakable = (text) => text.split(/(?<=[_-])/).flatMap((part, index) => (index ? [document.createElement('wbr'), part] : [part]));

/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {any}
 */
export const $ = (selector, root = document) => root.querySelector(selector);

/**
 * @param {HTMLElement} element
 * @param {string | null | undefined} message
 */
export function showMessage(element, message) {
  element.textContent = message ?? '';
  element.hidden = !message;
}

export const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
