import 'fake-indexeddb/auto';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import {
  enqueueFeedback,
  flushQueue,
  QUEUE_MAX_AGE_MS,
  QUEUE_MAX_ITEMS,
} from '../../src/utils/offline-queue.js';
import { WebhookError } from '../../src/utils/retry.js';
import type { WebhookPayload } from '../../src/types.js';

const URL_A = 'https://hooks.test/a';
const payload = (id: string) => ({ feedbackId: id, title: id }) as WebhookPayload;

async function drain(url = URL_A): Promise<string[]> {
  const sent: string[] = [];
  await flushQueue(url, async (p) => sent.push(p.feedbackId));
  return sent;
}

beforeEach(async () => {
  await drain(URL_A);
  await drain('https://hooks.test/b');
  vi.useRealTimers();
});

describe('offline queue', () => {
  test('flush sends oldest first, only for its webhook, and empties the queue', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1000);
    await enqueueFeedback(URL_A, payload('1'));
    vi.setSystemTime(2000);
    await enqueueFeedback('https://hooks.test/b', payload('other'));
    vi.setSystemTime(3000);
    await enqueueFeedback(URL_A, payload('2'));
    const delivered = vi.fn();
    expect(await flushQueue(URL_A, async (p) => p.feedbackId, delivered)).toBe(2);
    expect(delivered.mock.calls).toEqual([['1'], ['2']]);
    expect(await drain(URL_A)).toEqual([]);
    expect(await drain('https://hooks.test/b')).toEqual(['other']);
  });

  test('stops at a transient failure and keeps the rest', async () => {
    await enqueueFeedback(URL_A, payload('1'));
    await enqueueFeedback(URL_A, payload('2'));
    const send = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await flushQueue(URL_A, send)).toBe(0);
    expect(send).toHaveBeenCalledOnce();
    expect(await drain()).toEqual(['1', '2']);
  });

  test('drops payloads the server rejects (4xx) and reports them', async () => {
    await enqueueFeedback(URL_A, payload('bad'));
    await enqueueFeedback(URL_A, payload('good'));
    const rejected = vi.fn();
    const sent: string[] = [];
    await flushQueue(
      URL_A,
      async (p) => {
        if (p.feedbackId === 'bad') throw new WebhookError('nope', 400, false);
        sent.push(p.feedbackId);
      },
      undefined,
      rejected,
    );
    expect(sent).toEqual(['good']);
    expect(rejected).toHaveBeenCalledWith(expect.any(WebhookError));
    expect(await drain()).toEqual([]);
  });

  test('caps the queue and drops expired entries', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(0);
    await enqueueFeedback(URL_A, payload('expired'));
    vi.setSystemTime(QUEUE_MAX_AGE_MS + 1);
    for (let i = 0; i < QUEUE_MAX_ITEMS + 2; i++) {
      vi.setSystemTime(QUEUE_MAX_AGE_MS + 1 + i);
      await enqueueFeedback(URL_A, payload(`n${i}`));
    }
    const left = await drain();
    expect(left).toHaveLength(QUEUE_MAX_ITEMS);
    expect(left[0]).toBe('n2');
  });
});
