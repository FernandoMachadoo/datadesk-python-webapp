import { afterEach, describe, expect, it, vi } from 'vitest';

import { latestOnly } from '../js/latest.js';
import { createSlowWatcher, SLOW_AFTER_MS } from '../js/wake.js';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
};

describe('latestOnly', () => {
  it('aborta o pedido anterior e marca a resposta dele como obsoleta', async () => {
    const run = latestOnly();
    const first = deferred();
    let signal;
    const old = run((received) => {
      signal = received;
      return first.promise;
    });
    const recent = run(async () => 'novo');
    first.resolve('velho');
    expect(signal.aborted).toBe(true);
    await expect(old).resolves.toEqual({ stale: true });
    await expect(recent).resolves.toEqual({ stale: false, value: 'novo' });
  });

  it('engole o erro obsoleto, mas propaga o atual', async () => {
    const run = latestOnly();
    const first = deferred();
    const old = run(() => first.promise);
    const recent = run(async () => {
      throw new Error('atual');
    });
    const checks = Promise.all([expect(old).resolves.toEqual({ stale: true }), expect(recent).rejects.toThrow('atual')]);
    first.reject(new Error('velho'));
    await checks;
  });
});

describe('createSlowWatcher', () => {
  afterEach(() => vi.useRealTimers());

  it('avisa só depois do prazo e limpa quando todas terminam', () => {
    vi.useFakeTimers();
    const watcher = createSlowWatcher();
    const seen = [];
    watcher.subscribe((slow) => seen.push(slow));
    const first = watcher.track();
    const second = watcher.track();
    vi.advanceTimersByTime(SLOW_AFTER_MS - 1);
    expect(seen).toEqual([false]);
    vi.advanceTimersByTime(1);
    first();
    first();
    expect(seen.at(-1)).toBe(true);
    second();
    expect(seen.at(-1)).toBe(false);
  });

  it('requisição rápida não emite, e dá para cancelar a inscrição', () => {
    vi.useFakeTimers();
    const watcher = createSlowWatcher(10);
    const listener = vi.fn();
    const unsubscribe = watcher.subscribe(listener);
    watcher.track()();
    vi.advanceTimersByTime(20);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    watcher.track();
    vi.advanceTimersByTime(20);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
