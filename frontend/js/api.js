import { API_URL } from './config.js';
import { createSlowWatcher } from './wake.js';

const TOKEN_KEY = 'datadesk.token';
const UNAVAILABLE = 'Servidor indisponível. Tente novamente em instantes.';
const STORAGE_BLOCKED =
  'Não foi possível guardar a sessão: o navegador está bloqueando o armazenamento local. Libere-o para este site e tente de novo.';

export const slowRequests = createSlowWatcher();

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, retryAfter?: number | null }} [details]
   */
  constructor(message, { status = 0, retryAfter = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export const session = {
  /** @returns {string | null} */
  get token() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  /** @param {string} token */
  start(token) {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      throw new ApiError(STORAGE_BLOCKED);
    }
  },
  clear() {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Sem armazenamento não há sessão para apagar
    }
  },
  /** @param {{ expired?: boolean }} [options] */
  end({ expired = false } = {}) {
    this.clear();
    window.location.href = expired ? 'entrar.html?sessao=expirada' : 'entrar.html';
  },
};

/** @param {string} path caminho depois de /api, começando com "/" */
export const apiUrl = (path) => `${API_URL}/api${path}`;

/**
 * Cliente único da API (.ai/contracts/api-contract.md).
 * @param {string} path
 * @param {{
 *   method?: string,
 *   json?: unknown,
 *   formData?: FormData,
 *   signal?: AbortSignal,
 *   anonymous?: boolean,
 *   keepSession?: boolean,
 * }} [options] anonymous: não envia o token; keepSession: um 401 não encerra a sessão.
 * @returns {Promise<any>}
 */
export async function api(path, { method = 'GET', json, formData, signal, anonymous = false, keepSession = false } = {}) {
  const token = anonymous ? null : session.token;
  /** @type {Record<string, string>} */
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers['Content-Type'] = 'application/json';

  const done = slowRequests.track();
  try {
    let response;
    try {
      response = await fetch(apiUrl(path), {
        method,
        headers,
        body: json ? JSON.stringify(json) : formData,
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ApiError(UNAVAILABLE);
    }

    if (response.status === 204) return null;

    const body = await response.json().catch(() => null);
    if (response.ok) {
      if (body === null) throw new ApiError(UNAVAILABLE, { status: response.status });
      return body;
    }

    // Só encerra se o token recusado ainda for o atual
    if (response.status === 401 && token && !keepSession && session.token === token) session.end({ expired: true });

    const retryAfter = Number(response.headers.get('Retry-After')) || null;
    let message = body?.message ?? (response.status >= 500 ? UNAVAILABLE : 'Não foi possível concluir a operação.');
    if (response.status === 429 && retryAfter) message = `${message} Tente de novo em ${retryAfter} s.`;
    throw new ApiError(message, { status: response.status, retryAfter });
  } finally {
    done();
  }
}

/** Acorda a API assim que a página abre. Falhas são ignoradas: as chamadas reais tratam o erro. */
export async function pingHealth() {
  const done = slowRequests.track();
  try {
    await fetch(`${API_URL}/health`);
  } catch {
    // Silencioso de propósito
  } finally {
    done();
  }
}

/** @returns {boolean} falso quando redirecionou para a entrada */
export function requireSession() {
  if (session.token) return true;
  window.location.href = 'entrar.html';
  return false;
}
