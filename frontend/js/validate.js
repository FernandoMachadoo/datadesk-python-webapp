export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const LIMITS = { nameMin: 2, nameMax: 120, emailMax: 254, passwordMin: 8, passwordMax: 128 };

/**
 * @param {{ name: string, size: number }} file
 * @returns {string | null} mensagem de erro, ou null se o arquivo pode ser enviado
 */
export function validateCsvFile(file) {
  if (!/\.csv$/i.test(file.name)) return 'Envie um arquivo com extensão .csv.';
  if (file.size === 0) return 'O arquivo está vazio.';
  if (file.size > MAX_UPLOAD_BYTES) return 'O arquivo ultrapassa o limite de 2 MB.';
  return null;
}

/**
 * Espelha as regras de cadastro do contrato; o login só precisa dos campos preenchidos.
 * @param {'login' | 'register'} mode
 * @param {{ name?: string, email?: string, password?: string }} fields
 * @returns {{ field: 'name' | 'email' | 'password', message: string } | null} o primeiro campo com problema
 */
export function validateCredentials(mode, { name = '', email = '', password = '' }) {
  const problem = (/** @type {'name' | 'email' | 'password'} */ field, /** @type {string} */ message) => ({ field, message });
  if (mode === 'register') {
    const length = name.trim().length;
    if (length < LIMITS.nameMin) return problem('name', `Informe seu nome, com pelo menos ${LIMITS.nameMin} caracteres.`);
    if (length > LIMITS.nameMax) return problem('name', `O nome pode ter no máximo ${LIMITS.nameMax} caracteres.`);
  }
  const address = email.trim();
  if (!/^[^@\s]+@[^@\s]+$/.test(address) || address.length > LIMITS.emailMax) return problem('email', 'Informe um e-mail válido.');
  if (!password) return problem('password', 'Informe sua senha.');
  if (mode === 'register' && password.length < LIMITS.passwordMin) {
    return problem('password', `A senha precisa ter pelo menos ${LIMITS.passwordMin} caracteres.`);
  }
  if (password.length > LIMITS.passwordMax) return problem('password', `A senha pode ter no máximo ${LIMITS.passwordMax} caracteres.`);
  return null;
}
