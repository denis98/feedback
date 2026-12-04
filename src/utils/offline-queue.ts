/**
 * Offline queue: feedback that could not be delivered (offline, network
 * error, 5xx/429 after retries) is kept in IndexedDB and sent later — when
 * the browser comes back online or the widget mounts again.
 *
 * IndexedDB rather than localStorage: payloads carry screenshots and easily
 * exceed localStorage's ~5 MB. Entries expire after a week; at most 20 are
 * kept. Receivers should de-duplicate by `feedbackId`: a delivery whose
 * response got lost is sent again.
 */

import type { WebhookPayload } from '../types.js';
import { WebhookError } from './retry.js';

interface QueuedFeedback {
  id: string;
  webhookUrl: string;
  payload: WebhookPayload;
  queuedAt: number;
}

const DB_NAME = 'feedback-widget';
const STORE = 'outbox';
export const QUEUE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const QUEUE_MAX_ITEMS = 20;

export function isQueueSupported(): boolean {
  return typeof indexedDB !== 'undefined';
}

/** True for failures worth retrying later; 4xx rejections are final. */
export function isTransientFailure(err: unknown): boolean {
  return !(err instanceof WebhookError) || err.retryable;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Runs `fn` in one transaction and resolves when it has committed. */
async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function readAll(): Promise<QueuedFeedback[]> {
  const all = (await withStore<QueuedFeedback[]>('readonly', (s) => s.getAll())) ?? [];
  return all.sort((a, b) => a.queuedAt - b.queuedAt);
}

/** Stores a payload for later delivery. Drops expired and surplus old entries. */
export async function enqueueFeedback(webhookUrl: string, payload: WebhookPayload): Promise<void> {
  const now = Date.now();
  const all = await readAll();
  const keep = all.filter((e) => now - e.queuedAt < QUEUE_MAX_AGE_MS);
  const drop = [
    ...all.filter((e) => !keep.includes(e)),
    ...keep.slice(0, Math.max(0, keep.length - (QUEUE_MAX_ITEMS - 1))),
  ];
  await withStore('readwrite', (s) => {
    drop.forEach((e) => s.delete(e.id));
    s.put({ id: payload.feedbackId, webhookUrl, payload, queuedAt: now } satisfies QueuedFeedback);
  });
}

let flushing = false;

/**
 * Sends the queued payloads for `webhookUrl`, oldest first. Stops at the
 * first transient failure (still offline); drops payloads the server rejects
 * (4xx) and reports them via `onRejected`. Returns the number delivered.
 */
export async function flushQueue<R>(
  webhookUrl: string,
  send: (payload: WebhookPayload) => Promise<R>,
  onDelivered?: (result: R) => void,
  onRejected?: (error: Error) => void,
): Promise<number> {
  if (!isQueueSupported() || flushing) return 0;
  flushing = true;
  const run = async () => {
    let delivered = 0;
    const now = Date.now();
    for (const entry of await readAll()) {
      if (entry.webhookUrl !== webhookUrl) continue;
      if (now - entry.queuedAt >= QUEUE_MAX_AGE_MS) {
        await withStore('readwrite', (s) => s.delete(entry.id));
        continue;
      }
      try {
        const result = await send(entry.payload);
        await withStore('readwrite', (s) => s.delete(entry.id));
        delivered++;
        onDelivered?.(result);
      } catch (err) {
        if (isTransientFailure(err)) break;
        await withStore('readwrite', (s) => s.delete(entry.id));
        onRejected?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
    return delivered;
  };
  try {
    // One tab at a time, or two open tabs would send the same entry twice.
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    return locks ? await locks.request('feedback-widget-outbox', run) : await run();
  } finally {
    flushing = false;
  }
}
