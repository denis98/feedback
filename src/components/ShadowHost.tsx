import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders its children into a shadow root on a host element at the end of
 * <body>, so the page's CSS (`button {…}`, resets, utility classes) cannot
 * reach the widget. The host carries `data-feedback-widget`, which hides the
 * whole widget during screenshots and marks it for the selection logic.
 */

// Inherited properties still cross the shadow boundary: the host resets them
// (inline, so page rules on `div` lose) and `.fw-root` sets the widget's own.
const CSS = `
*, *::before, *::after { box-sizing: border-box; }
.fw-root {
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-size: 14px;
  line-height: 1.4;
  -webkit-font-smoothing: antialiased;
}
button, input, select, textarea { font-family: inherit; }
`;

function applyStyles(shadow: ShadowRoot): void {
  // Constructable sheets are CSSOM, so a strict CSP (no 'unsafe-inline'
  // style elements) does not block them.
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);
  }
}

export function ShadowHost({ children }: { children: ReactNode }) {
  const [mount, setMount] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const host = document.createElement('div');
    host.setAttribute('data-feedback-widget', '');
    host.setAttribute('data-feedback-host', '');
    host.style.setProperty('all', 'initial');
    const shadow = host.attachShadow({ mode: 'open' });
    applyStyles(shadow);
    const root = document.createElement('div');
    root.className = 'fw-root';
    shadow.appendChild(root);
    document.body.appendChild(host);
    setMount(root);
    return () => host.remove();
  }, []);

  return mount ? createPortal(children, mount) : null;
}
