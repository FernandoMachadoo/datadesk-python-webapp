import { rm } from 'node:fs/promises';
import { DATA_DIR } from './env.js';

/** onExit roda depois que o webServer foi encerrado, quando o SQLite já não está em uso. */
export default class CleanupReporter {
  async onExit() {
    await rm(DATA_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }

  printsToStdio() {
    return false;
  }
}
