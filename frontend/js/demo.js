import { api, session } from './api.js';
import { showMessage } from './dom.js';

export const REPLACE_SESSION_QUESTION =
  'Você já está conectado à sua conta. Abrir a demonstração vai encerrar essa sessão neste navegador. Continuar?';

/**
 * Abre a demonstração sem derrubar uma sessão real sem perguntar.
 * @param {{
 *   request?: typeof api,
 *   store?: Pick<typeof session, 'token' | 'start'>,
 *   confirm?: (message: string) => boolean,
 *   navigate?: (url: string) => void,
 * }} [deps]
 * @returns {Promise<boolean>} falso se a pessoa desistiu
 */
export async function startDemo({
  request = api,
  store = session,
  confirm = (message) => window.confirm(message),
  navigate = (url) => window.location.assign(url),
} = {}) {
  if (store.token) {
    let replaceable;
    try {
      replaceable = (await request('/auth/me', { keepSession: true })).is_demo === true;
    } catch (error) {
      // 401: a sessão guardada já não vale. Outras falhas: na dúvida, pergunta
      replaceable = /** @type {any} */ (error).status === 401;
    }
    if (!replaceable && !confirm(REPLACE_SESSION_QUESTION)) return false;
  }
  const { token, dataset_id: id } = await request('/datasets/demo', { method: 'POST', anonymous: true });
  store.start(token);
  navigate(`dataset.html?id=${id}`);
  return true;
}

export function setupDemoButtons() {
  const error = /** @type {HTMLElement} */ (document.querySelector('[data-demo-error]'));
  const buttons = /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('[data-demo]'));
  let busy = false;
  // aria-disabled em vez de disabled: o botão acionado continua com o foco
  const setBusy = (/** @type {boolean} */ value) => {
    busy = value;
    buttons.forEach((button) => {
      if (value) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
    });
  };

  buttons.forEach((button) =>
    button.addEventListener('click', async () => {
      if (busy) return;
      setBusy(true);
      showMessage(error, null);
      try {
        if (!(await startDemo())) setBusy(false);
      } catch (err) {
        showMessage(error, /** @type {Error} */ (err).message);
        setBusy(false);
      }
    }),
  );
  // Voltar pelo histórico restaura a página com os botões ainda desabilitados
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) setBusy(false);
  });
}

/** @param {{ is_demo?: boolean } | null | undefined} user */
export function applyDemoBanner(user) {
  const banner = /** @type {HTMLElement | null} */ (document.querySelector('#demo-banner'));
  if (banner) banner.hidden = !user?.is_demo;
}
