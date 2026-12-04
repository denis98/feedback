/**
 * Diagnostics: a small ring buffer of what happened before the feedback was
 * opened — console warnings/errors, uncaught errors, failed network requests
 * and SPA navigations — sent along so a bug report comes with its context.
 *
 * The hooks (console, fetch, XHR, history.pushState) are installed once and
 * stay in place; they only record while at least one provider is mounted.
 * Unpatching could break other libraries that wrapped them after us.
 *
 * Privacy: URLs are recorded without query string and hash (tokens often
 * live there); messages are truncated.
 */

export interface DiagnosticEntry {
  /** ISO time. */
  timestamp: string;
  category: 'console' | 'error' | 'network' | 'navigation';
  level: 'error' | 'warning' | 'info';
  message: string;
}

export const MAX_DIAGNOSTICS = 50;
const MAX_MESSAGE = 500;

const buffer: DiagnosticEntry[] = [];
let active = 0;
let installed = false;

export function recordDiagnostic(
  category: DiagnosticEntry['category'],
  level: DiagnosticEntry['level'],
  message: string,
): void {
  if (active === 0) return;
  buffer.push({
    timestamp: new Date().toISOString(),
    category,
    level,
    message: message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE)}…` : message,
  });
  if (buffer.length > MAX_DIAGNOSTICS) buffer.shift();
}

/** A copy of the recorded entries, oldest first. */
export function getDiagnostics(): DiagnosticEntry[] {
  return buffer.slice();
}

/** Starts recording; returns the matching stop. Calls nest (ref-counted). */
export function startDiagnostics(): () => void {
  if (typeof window === 'undefined') return () => {};
  install();
  active++;
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    active--;
    if (active === 0) buffer.length = 0;
  };
}

/** Origin + path only: query strings and hashes often carry tokens. */
export function stripUrl(url: string): string {
  try {
    const u = new URL(url, window.location.href);
    return u.origin + u.pathname;
  } catch {
    return url.split(/[?#]/)[0] ?? '';
  }
}

export function describeValue(v: unknown): string {
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (typeof v === 'string') return v;
  try {
    // shortcut: stringifies whole objects before truncating; fine for log-sized
    // values, revisit if apps log huge objects in hot paths.
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

function install(): void {
  if (installed) return;
  installed = true;

  // Console
  for (const level of ['warn', 'error'] as const) {
    const orig = console[level];
    console[level] = function (...args: unknown[]) {
      recordDiagnostic(
        'console',
        level === 'warn' ? 'warning' : 'error',
        args.map(describeValue).join(' '),
      );
      return orig.apply(console, args);
    };
  }

  // Uncaught errors (capture phase also sees failed <img>/<script> loads).
  window.addEventListener(
    'error',
    (e: Event) => {
      if (e instanceof ErrorEvent) {
        const where = e.filename ? ` (${stripUrl(e.filename)}:${e.lineno}:${e.colno})` : '';
        recordDiagnostic('error', 'error', `${e.message}${where}`);
        return;
      }
      const el = e.target;
      if (el instanceof HTMLElement && el !== document.documentElement) {
        const src = el.getAttribute('src') ?? el.getAttribute('href') ?? '';
        recordDiagnostic(
          'network',
          'error',
          `Failed to load <${el.tagName.toLowerCase()}> ${stripUrl(src)}`,
        );
      }
    },
    true,
  );
  window.addEventListener('unhandledrejection', (e) => {
    recordDiagnostic('error', 'error', `Unhandled rejection: ${describeValue(e.reason)}`);
  });

  // fetch: failed responses and network errors (user aborts are not errors).
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch;
    window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
      const req = typeof Request !== 'undefined' && input instanceof Request ? input : null;
      const method = (init?.method ?? req?.method ?? 'GET').toUpperCase();
      const url = stripUrl(req ? req.url : String(input));
      return origFetch(input, init).then(
        (res) => {
          if (res.status >= 400) {
            recordDiagnostic('network', 'error', `${method} ${url} → ${res.status}`);
          }
          return res;
        },
        (err: unknown) => {
          if (!(err instanceof Error && err.name === 'AbortError')) {
            recordDiagnostic('network', 'error', `${method} ${url} → ${describeValue(err)}`);
          }
          throw err;
        },
      );
    };
  }

  // XMLHttpRequest
  if (typeof XMLHttpRequest !== 'undefined') {
    const proto = XMLHttpRequest.prototype;
    const origOpen = proto.open;
    const origSend = proto.send;
    const requests = new WeakMap<XMLHttpRequest, string>();
    proto.open = function (this: XMLHttpRequest, method: string, url: string | URL) {
      requests.set(this, `${method.toUpperCase()} ${stripUrl(String(url))}`);
      // eslint-disable-next-line prefer-rest-params
      return origOpen.apply(this, arguments as unknown as Parameters<typeof origOpen>);
    } as typeof proto.open;
    proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      let aborted = false;
      this.addEventListener('abort', () => (aborted = true));
      this.addEventListener('loadend', () => {
        if (aborted || (this.status > 0 && this.status < 400)) return;
        const what = requests.get(this) ?? 'XHR';
        recordDiagnostic('network', 'error', `${what} → ${this.status || 'network error'}`);
      });
      return origSend.call(this, body);
    };
  }

  // SPA navigation
  const origPush = history.pushState;
  history.pushState = function (this: History, ...args: Parameters<History['pushState']>) {
    const url = args[2];
    if (url != null) recordDiagnostic('navigation', 'info', `→ ${stripUrl(String(url))}`);
    return origPush.apply(this, args);
  };
  window.addEventListener('popstate', () => {
    recordDiagnostic('navigation', 'info', `← ${stripUrl(window.location.href)}`);
  });
}
