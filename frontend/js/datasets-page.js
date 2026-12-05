import { setupAccountDeletion } from './account.js';
import { api, requireSession, session } from './api.js';
import { applyDemoBanner } from './demo.js';
import { $ } from './dom.js';
import { datasetCard, removeDataset } from './shelf.js';
import { createPanel, skeleton } from './states.js';
import { setupPage, setupReveal, toast } from './ui.js';
import { setupUpload } from './upload.js';

function init() {
  setupPage();

  const list = $('#dataset-list');
  const emptyState = $('#empty-state');
  const uploadError = $('#upload-error');

  /** @param {{ id: number, name: string }} dataset @param {number} index */
  const remove = (dataset, index) =>
    removeDataset({
      dataset,
      index,
      root: $('#shelf'),
      // Na lista vazia o envio é o próximo passo natural
      fallback: $('#pick-file'),
      error: uploadError,
      request: api,
      reload: () => shelf.reload(),
      notify: toast,
    });

  // Usuário e lista chegam juntos: nada de upload ou exclusão antes de saber se é a demonstração
  const shelf = createPanel($('#shelf'), {
    placeholder: () => skeleton('cards', 3),
    load: async (signal) => {
      const [user, datasets] = await Promise.all([api('/auth/me', { signal }), api('/datasets', { signal })]);
      return { user, datasets };
    },
    render: ({ user, datasets }) => {
      const demo = user.is_demo === true;
      applyDemoBanner(user);
      $('#user-name').textContent = user.name;
      const title = demo ? 'Dados da demonstração' : 'Meus dados';
      $('#page-title').textContent = title;
      document.title = `${title} · DataDesk`;
      $('#dropzone').hidden = demo;
      $('#account').hidden = demo;
      list.replaceChildren(
        ...datasets.map((/** @type {any} */ dataset, /** @type {number} */ index) =>
          datasetCard(dataset, index, { onRemove: demo ? null : remove }),
        ),
      );
      emptyState.hidden = datasets.length > 0;
      setupReveal(list);
    },
  });

  setupUpload({
    dropzone: $('#dropzone'),
    input: $('#file-input'),
    pick: $('#pick-file'),
    sample: $('#use-sample'),
    error: uploadError,
    overlay: $('#progress'),
    background: [...document.querySelectorAll('.skip-link, .masthead, #demo-banner, main, .wrap--foot')],
    request: api,
    onCreated: (id) => window.location.assign(`dataset.html?id=${id}`),
  });

  setupAccountDeletion({
    root: $('#account'),
    request: api,
    onDeleted: () => {
      session.clear();
      window.location.replace('index.html?conta=excluida');
    },
  });

  $('#logout').addEventListener('click', () => session.end());
  shelf.reload();
}

if (requireSession()) init();
