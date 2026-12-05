// Monta o site estático em dist/. O CSS já deve ter sido compilado (npm run build faz as duas coisas).
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { configSource, injectConnectPolicy, normalizeApiUrl } from './build-lib.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const apiUrl = normalizeApiUrl(process.env.API_URL);

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

for (const folder of ['css', 'js']) await cp(join(root, folder), join(dist, folder), { recursive: true });
await cp(join(root, 'favicon.svg'), join(dist, 'favicon.svg'));

const pages = (await readdir(root)).filter((name) => name.endsWith('.html'));
for (const page of pages) {
  const html = await readFile(join(root, page), 'utf8');
  await writeFile(join(dist, page), injectConnectPolicy(html, apiUrl));
}

await writeFile(join(dist, 'js', 'config.js'), configSource(apiUrl));

console.log(`dist/ pronto com ${pages.length} páginas. API: ${apiUrl || 'mesmo domínio'}`);
if (!apiUrl && process.env.VERCEL) {
  console.warn('Aviso: API_URL vazia na Vercel. Defina a variável com a URL da API.');
}
