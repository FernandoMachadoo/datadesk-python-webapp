import { setupDemoButtons } from './demo.js';
import { $, prefersReducedMotion } from './dom.js';
import { playPress } from './press.js';
import { setupPage, toast } from './ui.js';

const body = $('#press-body');
const status = $('#press-status');
const replay = $('#press-replay');

let playing = false;

// O botão continua visível durante a repetição para não perder o foco
async function play() {
  if (playing) return;
  playing = true;
  replay.setAttribute('aria-disabled', 'true');
  await playPress(body, status, { animate: !prefersReducedMotion() });
  playing = false;
  replay.removeAttribute('aria-disabled');
  replay.hidden = prefersReducedMotion();
}

$('#today').textContent = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' }).format(new Date());

setupPage();
setupDemoButtons();
replay.addEventListener('click', play);
play();

if (new URLSearchParams(window.location.search).get('conta') === 'excluida') {
  toast('Sua conta e seus arquivos foram excluídos.');
  window.history.replaceState(null, '', window.location.pathname);
}
