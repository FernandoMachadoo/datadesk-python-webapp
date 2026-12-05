export const SLOW_AFTER_MS = 4000;

/**
 * Observa requisições pendentes e avisa quando alguma passa do prazo
 * (no plano gratuito a API hiberna e a primeira resposta demora).
 * @param {number} [delay]
 */
export function createSlowWatcher(delay = SLOW_AFTER_MS) {
  /** @type {Set<(slow: boolean) => void>} */
  const listeners = new Set();
  let overdue = 0;

  const emit = () => listeners.forEach((listener) => listener(overdue > 0));

  return {
    /** @param {(slow: boolean) => void} listener */
    subscribe(listener) {
      listeners.add(listener);
      listener(overdue > 0);
      return () => listeners.delete(listener);
    },
    /** Registra uma requisição; chame a função devolvida quando ela terminar. */
    track() {
      let late = false;
      let finished = false;
      const timer = setTimeout(() => {
        late = true;
        overdue += 1;
        emit();
      }, delay);
      return () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (!late) return;
        overdue -= 1;
        emit();
      };
    },
  };
}
