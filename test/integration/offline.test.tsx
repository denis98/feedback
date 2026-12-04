import 'fake-indexeddb/auto';
import React from 'react';
import { describe, test, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { FeedbackProvider } from '../../src/components/FeedbackProvider.js';
import type { WebhookPayload } from '../../src/types.js';

const WEBHOOK_URL = 'http://localhost:3333/offline-webhook';
const received: WebhookPayload[] = [];
const ok = http.post(WEBHOOK_URL, async ({ request }) => {
  received.push((await request.json()) as WebhookPayload);
  return HttpResponse.json({ ticketId: 'T-1' });
});
const server = setupServer(ok);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  received.length = 0;
  server.resetHandlers();
});
afterAll(() => server.close());

const noRetry = { maxRetries: 0, baseDelay: 0, maxDelay: 0, backoffFactor: 1 };

async function submit(title: string) {
  const user = userEvent.setup();
  await user.hover(screen.getByRole('button', { name: /open feedback/i }));
  await user.click(await screen.findByRole('button', { name: /feedback: bug/i }));
  await user.type(screen.getByLabelText(/title/i), title);
  await user.click(screen.getByRole('button', { name: /submit/i }));
}

describe('offline queue (integration)', () => {
  test('network failure queues the feedback; it is sent when back online', async () => {
    server.use(http.post(WEBHOOK_URL, () => HttpResponse.error()));
    const onSuccess = vi.fn();
    const onError = vi.fn();
    render(
      <FeedbackProvider
        shadowDom={false}
        webhookUrl={WEBHOOK_URL}
        selectionMode="none"
        retry={noRetry}
        onSuccess={onSuccess}
        onError={onError}
      >
        <div>App</div>
      </FeedbackProvider>,
    );
    await submit('Queued one');
    expect(await screen.findByText(/^saved$/i)).toBeInTheDocument();
    expect(onError).not.toHaveBeenCalled();

    server.resetHandlers(ok);
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]?.title).toBe('Queued one');
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({ ticketId: 'T-1' }));
  });

  test('known offline: queued without trying; delivered on the next mount', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { unmount } = render(
      <FeedbackProvider shadowDom={false} webhookUrl={WEBHOOK_URL} selectionMode="none">
        <div>App</div>
      </FeedbackProvider>,
    );
    await submit('While offline');
    expect(await screen.findByText(/^saved$/i)).toBeInTheDocument();
    expect(received).toHaveLength(0);
    unmount();
    onLine.mockRestore();

    render(
      <FeedbackProvider shadowDom={false} webhookUrl={WEBHOOK_URL} selectionMode="none">
        <div>App</div>
      </FeedbackProvider>,
    );
    await waitFor(() => expect(received.map((p) => p.title)).toEqual(['While offline']));
  });

  test('a 4xx rejection is not queued: the error shows and the draft stays', async () => {
    server.use(http.post(WEBHOOK_URL, () => new HttpResponse(null, { status: 422 })));
    render(
      <FeedbackProvider
        shadowDom={false}
        webhookUrl={WEBHOOK_URL}
        selectionMode="none"
        retry={noRetry}
      >
        <div>App</div>
      </FeedbackProvider>,
    );
    await submit('Rejected');
    expect(await screen.findByRole('alert')).toHaveTextContent(/422/);
    expect(screen.getByLabelText(/title/i)).toHaveValue('Rejected');
  });

  test('offlineQueue={false} shows the error instead', async () => {
    server.use(http.post(WEBHOOK_URL, () => HttpResponse.error()));
    render(
      <FeedbackProvider
        shadowDom={false}
        webhookUrl={WEBHOOK_URL}
        selectionMode="none"
        retry={noRetry}
        offlineQueue={false}
      >
        <div>App</div>
      </FeedbackProvider>,
    );
    await submit('No queue');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
