/** Funções puras do build estático, separadas para poderem ser testadas. */

/**
 * @param {string | undefined} value variável de ambiente API_URL
 * @returns {string} vazio (mesmo domínio) ou a URL base sem barra final
 */
export function normalizeApiUrl(value) {
  const text = (value ?? '').trim();
  if (!text) return '';
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`API_URL inválida: use uma URL completa, como https://sua-api.onrender.com (recebido: ${text})`);
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('API_URL precisa ser http(s), sem usuário, senha, consulta ou fragmento.');
  }
  // O cliente já acrescenta /api
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '').replace(/\/api$/, '');
}

/** @param {string} apiUrl já normalizada */
export function configSource(apiUrl) {
  return `// Gerado pelo build a partir de API_URL\nexport const API_URL = ${JSON.stringify(apiUrl)};\n`;
}

/**
 * Restringe as conexões da página à própria origem e à API. Soma-se ao cabeçalho do vercel.json,
 * que não consegue ler variáveis de ambiente.
 * @param {string} html
 * @param {string} apiUrl já normalizada
 */
export function injectConnectPolicy(html, apiUrl) {
  const sources = apiUrl ? `'self' ${new URL(apiUrl).origin}` : "'self'";
  const marker = '<meta charset="utf-8" />';
  if (!html.includes(marker)) throw new Error('HTML sem <meta charset="utf-8" />: não há onde inserir a política.');
  return html.replace(marker, `${marker}\n    <meta http-equiv="Content-Security-Policy" content="connect-src ${sources}" />`);
}
