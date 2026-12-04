import { describe, test, expect, vi, afterEach, beforeAll } from 'vitest';
import {
  getDiagnostics,
  MAX_DIAGNOSTICS,
  recordDiagnostic,
  startDiagnostics,
  stripUrl,
} from '../../src/utils/diagnostics.js';

// The hooks wrap whatever is installed at the first start: stub them first.
const consoleError = vi.fn();
const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.includes('offline')) throw new TypeError('Failed to fetch');
  return new Response('', { status: url.includes('missing') ? 404 : 200 });
});
beforeAll(() => {
  console.error = consoleError;
  window.fetch = fakeFetch as typeof fetch;
});

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
});

describe('diagnostics', () => {
  test('records nothing until started; stop clears', () => {
    recordDiagnostic('console', 'info', 'ignored');
    expect(getDiagnostics()).toEqual([]);
    stop = startDiagnostics();
    recordDiagnostic('console', 'info', 'kept');
    expect(getDiagnostics().map((d) => d.message)).toEqual(['kept']);
    stop();
    expect(getDiagnostics()).toEqual([]);
  });

  test('is a ring buffer with truncated messages', () => {
    stop = startDiagnostics();
    for (let i = 0; i < MAX_DIAGNOSTICS + 5; i++) recordDiagnostic('console', 'info', `m${i}`);
    const all = getDiagnostics();
    expect(all).toHaveLength(MAX_DIAGNOSTICS);
    expect(all[0]?.message).toBe('m5');
    recordDiagnostic('console', 'info', 'x'.repeat(2000));
    expect(getDiagnostics().at(-1)?.message).toHaveLength(501);
  });

  test('captures console.error and still logs', () => {
    stop = startDiagnostics();
    console.error('Boom', { id: 1 }, new Error('inner'));
    expect(consoleError).toHaveBeenCalledWith('Boom', { id: 1 }, expect.any(Error));
    expect(getDiagnostics().at(-1)).toMatchObject({
      category: 'console',
      level: 'error',
      message: 'Boom {"id":1} Error: inner',
    });
  });

  test('records failed fetches without query string, not successful ones', async () => {
    stop = startDiagnostics();
    await window.fetch('https://api.test/ok?token=1');
    await window.fetch('https://api.test/missing?token=1', { method: 'post' });
    await expect(window.fetch('https://api.test/offline#x')).rejects.toThrow();
    expect(getDiagnostics().map((d) => d.message)).toEqual([
      'POST https://api.test/missing → 404',
      'GET https://api.test/offline → TypeError: Failed to fetch',
    ]);
    expect(stripUrl('https://api.test/v1/users?token=abc#x')).toBe('https://api.test/v1/users');
  });

  test('records pushState navigations', () => {
    stop = startDiagnostics();
    history.pushState({}, '', '/orders/42?secret=1');
    expect(getDiagnostics().at(-1)).toMatchObject({
      category: 'navigation',
      message: `→ ${window.location.origin}/orders/42`,
    });
  });
});
