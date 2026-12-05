import { showMessage } from './dom.js';

export const DELETE_WORD = 'EXCLUIR';

/**
 * Exclusão de conta com confirmação digitada.
 * @param {{
 *   root: HTMLElement,
 *   request: (path: string, options: { method: string }) => Promise<unknown>,
 *   onDeleted: () => void,
 * }} options
 */
export function setupAccountDeletion({ root, request, onDeleted }) {
  const query = (/** @type {string} */ selector) => /** @type {any} */ (root.querySelector(selector));
  const open = query('[data-account-open]');
  const form = query('form');
  const input = query('input');
  const confirm = query('[type="submit"]');
  const cancel = query('[data-account-cancel]');
  const error = query('.error');
  const matches = () => input.value.trim().toUpperCase() === DELETE_WORD;
  let busy = false;

  const setBusy = (/** @type {boolean} */ value) => {
    busy = value;
    input.disabled = cancel.disabled = value;
    confirm.disabled = value || !matches();
  };

  const toggle = (/** @type {boolean} */ shown) => {
    form.hidden = !shown;
    open.hidden = shown;
    open.setAttribute('aria-expanded', String(shown));
    input.value = '';
    confirm.disabled = true;
    showMessage(error, null);
  };

  open.addEventListener('click', () => {
    toggle(true);
    input.focus();
  });
  const dismiss = () => {
    if (busy) return;
    toggle(false);
    open.focus();
  };
  cancel.addEventListener('click', dismiss);
  form.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    dismiss();
  });
  input.addEventListener('input', () => {
    confirm.disabled = !matches();
  });
  form.addEventListener('submit', async (/** @type {Event} */ event) => {
    event.preventDefault();
    if (busy || !matches()) return;
    setBusy(true);
    showMessage(error, null);
    try {
      await request('/auth/me', { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setBusy(false);
      showMessage(error, /** @type {Error} */ (err).message);
      input.focus();
    }
  });
}
