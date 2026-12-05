// Falha se css/main.css (versionado) não corresponder à compilação atual do SCSS.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import * as sass from 'sass';

const root = new URL('..', import.meta.url);
const { css } = sass.compile(fileURLToPath(new URL('scss/main.scss', root)), { style: 'compressed' });
const committed = await readFile(new URL('css/main.css', root), 'utf8');
// A linha final e o CRLF de um checkout no Windows não contam como divergência
const normalize = (/** @type {string} */ text) => text.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '').trimEnd();

if (normalize(css) !== normalize(committed)) {
  console.error('css/main.css está diferente do SCSS. Rode "npm run build:css" e inclua o resultado no commit.');
  process.exit(1);
}
console.log('css/main.css confere com o SCSS.');
