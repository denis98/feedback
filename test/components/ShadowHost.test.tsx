import React from 'react';
import { describe, test, expect } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FeedbackProvider } from '../../src/components/FeedbackProvider.js';

function shadow(): HTMLElement {
  const host = document.querySelector('[data-feedback-host]');
  // within() only needs querySelectorAll, which a ShadowRoot has.
  return host!.shadowRoot as unknown as HTMLElement;
}

describe('shadow DOM (default)', () => {
  test('renders the widget into a shadow root on a body-level host', async () => {
    const { unmount } = render(
      <FeedbackProvider webhookUrl="http://test/webhook" selectionMode="none">
        <div>App Content</div>
      </FeedbackProvider>,
    );
    await waitFor(() => expect(document.querySelector('[data-feedback-host]')).not.toBeNull());
    const host = document.querySelector<HTMLElement>('[data-feedback-host]')!;
    expect(host.parentElement).toBe(document.body);
    expect(host).toHaveAttribute('data-feedback-widget');
    expect(host.style.getPropertyValue('all')).toBe('initial');
    // Not reachable from the page DOM…
    expect(screen.queryByRole('button', { name: /open feedback/i })).toBeNull();
    // …but inside the shadow root, and usable.
    const user = userEvent.setup();
    await user.hover(within(shadow()).getByRole('button', { name: /open feedback/i }));
    await user.click(within(shadow()).getByRole('button', { name: /feedback: bug/i }));
    expect(within(shadow()).getByRole('dialog')).toBeInTheDocument();
    expect(within(shadow()).getByLabelText(/title/i)).toBe(host.shadowRoot!.activeElement);
    unmount();
    expect(document.querySelector('[data-feedback-host]')).toBeNull();
  });
});
