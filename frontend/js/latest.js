/**
 * Garante que só a resposta do pedido mais recente seja usada: o anterior é abortado
 * e, se ainda assim responder, volta marcado como obsoleto.
 */
export function latestOnly() {
  let sequence = 0;
  /** @type {AbortController | null} */
  let controller = null;

  /**
   * @template T
   * @param {(signal: AbortSignal) => Promise<T>} task
   * @returns {Promise<{ stale: true } | { stale: false, value: T }>}
   */
  return async function run(task) {
    controller?.abort();
    controller = new AbortController();
    const mine = ++sequence;
    try {
      const value = await task(controller.signal);
      return mine === sequence ? { stale: false, value } : { stale: true };
    } catch (error) {
      if (mine !== sequence) return { stale: true };
      throw error;
    }
  };
}
