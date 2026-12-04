import { describe, test, expect } from 'vitest';
import { act } from '@testing-library/react';
import { mountFeedbackWidget } from '../../src/mount.js';

describe('mountFeedbackWidget (no React app)', () => {
  test('mounts, opens, updates and destroys', () => {
    let widget!: ReturnType<typeof mountFeedbackWidget>;
    act(() => {
      widget = mountFeedbackWidget({
        webhookUrl: 'http://test/webhook',
        selectionMode: 'none',
        shadowDom: false,
      });
    });
    expect(document.querySelector('[data-feedback-mount]')).not.toBeNull();
    act(() => widget.open());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    act(() => widget.update({ locale: 'de' }));
    expect(document.body.textContent).toContain('Feedback senden');
    act(() => widget.close());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    act(() => widget.destroy());
    expect(document.querySelector('[data-feedback-mount]')).toBeNull();
  });
});
