import { pingHealth, slowRequests } from './api.js';
import { h, prefersReducedMotion } from './dom.js';

const SUN = 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m11.4 0 1.4 1.4M4.9 4.9l1.4 1.4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z';
const MOON = 'M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10z';
const WAKE_MESSAGE = 'O servidor está acordando. No plano gratuito, a primeira resposta pode levar até um minuto.';
const TOAST_MS = 3200;
const COUNT_MS = 1100;

/** @param {string} path */
function icon(path) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const attributes = {
    viewBox: '0 0 24 24',
    width: '18',
    height: '18',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
  const shape = document.createElementNS(ns, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

export function setupTheme() {
  const buttons = document.querySelectorAll('[data-theme-toggle]');
  const paint = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    buttons.forEach((button) => {
      button.setAttribute('aria-label', dark ? 'Usar tema claro' : 'Usar tema escuro');
      button.replaceChildren(icon(dark ? SUN : MOON));
    });
  };

  buttons.forEach((button) =>
    button.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem('datadesk.theme', next);
      } catch {
        // Sem armazenamento a escolha vale só nesta página
      }
      paint();
    }),
  );
  paint();
}

/** @type {IntersectionObserver | null} */
let revealObserver = null;

/** @param {ParentNode} [root] */
export function setupReveal(root = document) {
  // Avisa o theme-init.js de que há quem revele o conteúdo escondido
  document.documentElement.dataset.ready = 'true';
  const pending = root.querySelectorAll('.reveal:not(.is-visible)');
  if (typeof IntersectionObserver === 'undefined') {
    pending.forEach((element) => element.classList.add('is-visible'));
    return;
  }
  revealObserver ??= new IntersectionObserver(
    (entries, observer) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  pending.forEach((element) => revealObserver?.observe(element));
}

/**
 * @param {HTMLElement} element
 * @param {number} target
 * @param {(value: number) => string} format
 */
export function countUp(element, target, format) {
  if (prefersReducedMotion()) {
    element.textContent = format(target);
    return;
  }
  const started = performance.now();
  let settled = false;
  const step = (/** @type {number} */ now) => {
    if (settled) return;
    const progress = Math.max(0, Math.min((now - started) / COUNT_MS, 1));
    element.textContent = format(target * (1 - Math.pow(1 - progress, 4)));
    if (progress < 1) requestAnimationFrame(step);
  };
  element.textContent = format(0);
  requestAnimationFrame(step);
  // Aba em segundo plano não pode deixar um número pela metade
  setTimeout(() => {
    settled = true;
    element.textContent = format(target);
  }, COUNT_MS + 100);
}

const ANNOUNCE_DELAY_MS = 60;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let pendingAnnouncement;

/** Região viva única: precisa existir vazia antes de receber a primeira mensagem. */
function announcer() {
  return document.getElementById('announcer') ?? document.body.appendChild(h('div', { id: 'announcer', class: 'sr-only', role: 'status' }));
}

/**
 * Anuncia a leitores de tela. Mensagens em sequência rápida: vale a última.
 * @param {string} message
 */
export function announce(message) {
  const region = announcer();
  region.textContent = '';
  clearTimeout(pendingAnnouncement);
  pendingAnnouncement = setTimeout(() => {
    region.textContent = message;
  }, ANNOUNCE_DELAY_MS);
}

/** @param {string} message */
export function toast(message) {
  const element = h('div', { class: 'toast' }, message);
  document.body.append(element);
  announce(message);
  setTimeout(() => element.remove(), TOAST_MS);
}

/** @param {{ subscribe: (listener: (slow: boolean) => void) => unknown }} [watcher] */
export function setupWakeNotice(watcher = slowRequests) {
  const region = h('div', { class: 'wake', role: 'status' });
  document.body.append(region);
  watcher.subscribe((slow) => {
    region.replaceChildren(...(slow ? [h('p', {}, WAKE_MESSAGE)] : []));
  });
}

/**
 * Soltar um arquivo fora da área de envio faria o navegador abri-lo no lugar da página.
 * @param {Document} [target]
 */
export function guardFileDrop(target = document) {
  const carriesFiles = (/** @type {any} */ event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  target.addEventListener('dragover', (/** @type {any} */ event) => {
    // A área de envio já tratou o evento antes de ele chegar aqui
    if (!carriesFiles(event) || event.defaultPrevented) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  });
  target.addEventListener('drop', (event) => {
    if (carriesFiles(event)) event.preventDefault();
  });
}

/** Inicialização comum a todas as páginas. */
export function setupPage({ wakeApi = true } = {}) {
  announcer();
  setupTheme();
  setupReveal();
  guardFileDrop();
  if (!wakeApi) return;
  setupWakeNotice();
  pingHealth();
}
