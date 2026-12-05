import { showMessage } from './dom.js';
import { announce } from './ui.js';
import { validateCsvFile } from './validate.js';

const STEP_MS = 420;

/**
 * Os passos acompanham a espera e só terminam quando a API responde de verdade.
 * @param {HTMLElement} overlay
 */
function showProgress(overlay) {
  const steps = [...overlay.querySelectorAll('li')];
  overlay.hidden = false;
  // Os botões ficam desabilitados e o fundo inerte: o foco vem para a cortina
  /** @type {HTMLElement | null} */ (overlay.querySelector('.progress__card'))?.focus();
  let current = 0;
  let announced = -1;
  const paint = () => {
    if (announced !== current) {
      announced = current;
      announce(steps[current]?.textContent ?? '');
    }
    steps.forEach((step, index) => {
      step.classList.toggle('is-done', index < current);
      step.classList.toggle('is-active', index === current);
    });
  };
  paint();
  const timer = setInterval(() => {
    if (current < steps.length - 1) current += 1;
    paint();
  }, STEP_MS);
  return () => {
    clearInterval(timer);
    announce('');
    overlay.hidden = true;
  };
}

/**
 * @param {{
 *   dropzone: HTMLElement, input: HTMLInputElement, pick: HTMLButtonElement, sample: HTMLButtonElement,
 *   error: HTMLElement, overlay: HTMLElement,
 *   background?: Element[],
 *   request: (path: string, options: { method: string, formData?: FormData }) => Promise<{ id: number }>,
 *   onCreated: (id: number) => void,
 * }} options
 */
export function setupUpload({ dropzone, input, pick, sample, error, overlay, background = [], request, onCreated }) {
  let busy = false;
  let hideProgress = () => {};
  const setBusy = (/** @type {boolean} */ value) => {
    busy = value;
    pick.disabled = sample.disabled = value;
    // Com a cortina aberta, o que está atrás não recebe foco, clique nem leitura
    background.forEach((element) => element.toggleAttribute('inert', value));
  };

  /** @param {() => Promise<{ id: number }>} send */
  async function submit(send) {
    if (busy) return;
    showMessage(error, null);
    const focused = /** @type {HTMLElement | null} */ (document.activeElement);
    setBusy(true);
    hideProgress = showProgress(overlay);
    try {
      const dataset = await send();
      onCreated(dataset.id);
    } catch (err) {
      hideProgress();
      setBusy(false);
      showMessage(error, /** @type {Error} */ (err).message);
      // Devolve o foco que o fundo inerte tirou
      (focused && focused !== document.body ? focused : pick).focus();
    }
  }

  /** @param {File} file */
  function uploadFile(file) {
    const problem = validateCsvFile(file);
    if (problem) {
      showMessage(error, problem);
      return;
    }
    const formData = new FormData();
    formData.append('file', file);
    submit(() => request('/datasets', { method: 'POST', formData }));
  }

  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) uploadFile(file);
    input.value = '';
  });
  sample.addEventListener('click', () => submit(() => request('/datasets/sample', { method: 'POST' })));

  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzone.classList.add('is-over');
  });
  dropzone.addEventListener('dragleave', (event) => {
    if (!dropzone.contains(/** @type {Node | null} */ (event.relatedTarget))) dropzone.classList.remove('is-over');
  });
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzone.classList.remove('is-over');
    const file = event.dataTransfer?.files[0];
    if (file) uploadFile(file);
  });

  // Voltar pelo histórico restaura a página com a cortina de progresso aberta
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    hideProgress();
    setBusy(false);
  });
}
