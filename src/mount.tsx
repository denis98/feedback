import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { FeedbackProvider } from './components/FeedbackProvider.js';
import { useFeedbackContext } from './context/FeedbackContext.js';
import type { FeedbackContextValue, FeedbackProviderConfig } from './types.js';

export interface FeedbackWidgetInstance {
  /** Start a feedback (selection, or the form with `selectionMode: 'none'`). */
  open: () => void;
  /** Close and discard the current feedback. */
  close: () => void;
  /** Change options, e.g. `update({ user })` after login. Merged onto the current ones. */
  update: (options: Partial<FeedbackProviderConfig>) => void;
  /** Remove the widget from the page. */
  destroy: () => void;
}

/**
 * Mounts the widget without a React app around it (Vue, Angular, plain HTML…).
 * Zones come from `data-feedback-zone` attributes (auto-discovery).
 *
 * ```js
 * const widget = mountFeedbackWidget({ webhookUrl: '/api/feedback', screenshot: true });
 * document.querySelector('#help').onclick = () => widget.open();
 * ```
 */
export function mountFeedbackWidget(options: FeedbackProviderConfig): FeedbackWidgetInstance {
  const container = document.createElement('div');
  container.setAttribute('data-feedback-mount', '');
  document.body.appendChild(container);
  const root = createRoot(container);

  let ctx: FeedbackContextValue | null = null;
  function Bridge() {
    ctx = useFeedbackContext();
    return null;
  }

  let current = options;
  // Synchronous, so open() works right after mount/update.
  const render = () =>
    flushSync(() =>
      root.render(
        <FeedbackProvider {...current}>
          <Bridge />
        </FeedbackProvider>,
      ),
    );
  render();

  return {
    open: () => ctx?.openWidget(),
    close: () => ctx?.closeWidget(),
    update(next) {
      current = { ...current, ...next };
      render();
    },
    destroy() {
      root.unmount();
      container.remove();
    },
  };
}
