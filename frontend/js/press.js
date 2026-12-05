// Cena ilustrativa da capa; o relatório real é aberto pelo botão de demonstração
import { h } from './dom.js';

const HEADERS = ['data', 'regiao', 'receita'];
const TYPES = ['Data', 'Categoria', 'Número'];
const ROWS = [
  ['08/08/2025', 'Sudeste', '552,48'],
  ['07/06/2025', 'Sul', '1.246,33'],
  ['12/04/2025', 'Sudeste', '536,10'],
  ['11/06/2025', 'Nordeste', '121,99'],
  ['14/10/2025', 'Sudeste', '3.162,02'],
  ['25/10/2025', 'Sul', '120,74'],
];
/** @type {[string, number][]} */
const STORY_BARS = [
  ['Sudeste', 46],
  ['Sul', 21],
  ['Nordeste', 18],
  ['Norte', 15],
];

function story() {
  const bars = STORY_BARS.map(([label, share], index) => {
    const fill = h('i', {});
    fill.style.width = `${share * 2}%`;
    fill.style.animationDelay = `${index * 80}ms`;
    return h('div', { class: 'story-bar' }, h('span', {}, label), h('div', {}, fill), h('span', { class: 'num' }, `${share}%`));
  });
  const headline = h('p', { class: 'story__headline' }, 'Sudeste concentra ', h('span', { class: 'marker is-visible' }, '46% da receita'));
  return h(
    'div',
    { class: 'story' },
    headline,
    h('p', {}, 'O segundo lugar, Sul, responde por 21%.'),
    h('div', { class: 'story__bars' }, ...bars),
  );
}

/**
 * Toca a cena uma única vez (sem laço) e termina no relatório pronto.
 * @param {HTMLElement} body
 * @param {HTMLElement} status
 * @param {{ animate?: boolean, wait?: (ms: number) => Promise<unknown> }} [options]
 */
export async function playPress(body, status, { animate = true, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const pause = async (/** @type {number} */ ms) => {
    if (animate) await wait(ms);
  };
  const types = h('tr', {}, ...HEADERS.map(() => h('td', {}, ' ')));
  const rows = h('tbody', {}, types);
  body.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ...HEADERS.map((name) => h('th', {}, name)))), rows));

  status.textContent = 'lendo';
  for (const row of ROWS) {
    rows.append(h('tr', {}, ...row.map((cell) => h('td', {}, cell))));
    await pause(190);
  }

  status.textContent = 'classificando';
  await pause(260);
  for (const [index, type] of TYPES.entries()) {
    types.children[index].replaceChildren(h('span', { class: 'tag' }, type));
    await pause(240);
  }

  status.textContent = 'escrevendo';
  await pause(420);
  body.append(story());
  status.textContent = 'pronto';
}
