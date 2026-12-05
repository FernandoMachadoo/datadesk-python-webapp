import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PORT = 5001;
export const BASE_URL = `http://127.0.0.1:${PORT}`;
export const DATA_DIR = join(tmpdir(), `datadesk-e2e-${PORT}`);

/** PYTHON tem prioridade; sem ela, usa o venv do backend e, na falta dele (CI), o Python do PATH. */
export function pythonPath() {
  if (process.env.PYTHON) return process.env.PYTHON;
  const venv = process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';
  const local = fileURLToPath(new URL(`../../backend/.venv/${venv}`, import.meta.url));
  return existsSync(local) ? local : 'python';
}
