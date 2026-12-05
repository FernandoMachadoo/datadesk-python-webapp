import { api, session } from './api.js';
import { applyDemoBanner, setupDemoButtons } from './demo.js';
import { $, showMessage } from './dom.js';
import { setupTabs } from './tabs.js';
import { setupPage } from './ui.js';
import { LIMITS, validateCredentials } from './validate.js';

const form = $('#auth-form');
const error = $('#auth-error');
const submit = $('#auth-submit');
const nameField = $('#name-field');
const passwordInput = form.elements.password;
const nameInput = form.elements.namedItem('name');
const inputs = [nameInput, form.elements.namedItem('email'), passwordInput];

/** @type {'login' | 'register'} */
let mode = 'login';

/**
 * Liga o campo ao erro e, no cadastro, às regras de nome e senha.
 * @param {HTMLInputElement} input
 * @param {boolean} [invalid]
 */
function describe(input, invalid = false) {
  const hasRules = mode === 'register' && input.name !== 'email';
  const ids = [invalid ? 'auth-error' : '', hasRules ? 'register-note' : ''].filter(Boolean);
  if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
  else input.removeAttribute('aria-describedby');
  if (invalid) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

inputs.forEach((input) =>
  input.addEventListener('input', () => {
    if (input.hasAttribute('aria-invalid')) describe(input);
  }),
);

const tabs = setupTabs($('[role="tablist"]'), $('#auth-panel'), (tab) => {
  mode = tab.id === 'tab-register' ? 'register' : 'login';
  const registering = mode === 'register';
  nameField.hidden = !registering;
  nameInput.required = registering;
  inputs.forEach((input) => describe(input));
  $('#register-note').hidden = !registering;
  passwordInput.autocomplete = registering ? 'new-password' : 'current-password';
  if (registering) passwordInput.minLength = LIMITS.passwordMin;
  else passwordInput.removeAttribute('minlength');
  submit.textContent = registering ? 'Criar conta' : 'Entrar';
  showMessage(error, null);
});

form.addEventListener('submit', async (/** @type {Event} */ event) => {
  event.preventDefault();
  const fields = /** @type {Record<string, string>} */ (Object.fromEntries(new FormData(form)));
  const problem = validateCredentials(mode, fields);
  showMessage(error, problem?.message);
  inputs.forEach((input) => describe(input));
  if (problem) {
    const input = form.elements.namedItem(problem.field);
    describe(input, true);
    input.focus();
    return;
  }

  submit.disabled = true;
  const { name, email, password } = fields;
  try {
    const { token } = await api(`/auth/${mode}`, {
      method: 'POST',
      anonymous: true,
      json: mode === 'register' ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password },
    });
    session.start(token);
    window.location.href = 'datasets.html';
  } catch (err) {
    showMessage(error, /** @type {Error} */ (err).message);
    submit.disabled = false;
    submit.focus();
  }
});

window.addEventListener('pageshow', (event) => {
  if (event.persisted) submit.disabled = false;
});

const query = new URLSearchParams(window.location.search);
tabs.select($(query.get('modo') === 'cadastro' ? '#tab-register' : '#tab-login'));
$('#session-note').hidden = query.get('sessao') !== 'expirada';

setupPage();
setupDemoButtons();

// Quem tem conta vai direto para os dados; o visitante da demonstração fica e pode se cadastrar
if (session.token) {
  api('/auth/me', { keepSession: true })
    .then((user) => {
      if (user.is_demo) applyDemoBanner(user);
      else window.location.replace('datasets.html');
    })
    .catch((err) => {
      if (err.status === 401) session.clear();
    });
}
