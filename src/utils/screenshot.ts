/**
 * Screenshot utility
 *
 * Goal: a faithful, pixel-perfect screenshot — for the full page AND for a
 * single selected region of the screen.
 *
 * Strategy (both scopes):
 *   - Default: modern-screenshot (domToPng) re-renders the DOM. No permission
 *     prompt, works in every browser; may drop canvas/WebGL, cross-origin
 *     iframes or some fonts.
 *   - `pixelPerfect`: Screen Capture API (getDisplayMedia + preferCurrentTab)
 *     grabs a real frame of the tab, cropped to the selection. The browser asks
 *     once; the stream is kept for further shots until releaseScreenCapture().
 *     Falls back to the DOM render when unavailable or denied.
 *
 * Widget elements are hidden before capture and restored afterwards.
 */

import { domToPng } from 'modern-screenshot';
import type { ClipRect } from '../types.js';

export interface ScreenshotOptions {
  /** Capture a specific element instead of the full viewport. */
  targetEl?: HTMLElement;
  /**
   * Capture an arbitrary rectangle (CSS px, viewport-relative). Takes priority
   * over targetEl. Used by free region ("rubber-band") selection.
   */
  clip?: { x: number; y: number; width: number; height: number };
  /** Include the mouse cursor. Default: false */
  cursor?: boolean;
  /** Use the Screen Capture API (permission prompt) instead of the DOM render. */
  pixelPerfect?: boolean;
  /**
   * Extra CSS selectors whose elements are blacked out in the image, on top of
   * `[data-feedback-mask]` and password inputs.
   */
  mask?: string[];
}

/** A rectangle in device pixels of a captured frame. */
export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

const WIDGET_SELECTOR = '[data-feedback-widget], [data-feedback-modal]';

// ── Hide / restore helpers ────────────────────────────────────────────────────

type HiddenEntry = { el: HTMLElement; display: string };

function hideWidgets(): HiddenEntry[] {
  return Array.from(document.querySelectorAll<HTMLElement>(WIDGET_SELECTOR)).map((el) => {
    const display = el.style.display;
    el.style.display = 'none';
    return { el, display };
  });
}

function restoreWidgets(entries: HiddenEntry[]): void {
  entries.forEach(({ el, display }) => {
    el.style.display = display;
  });
}

function hideCursor(): () => void {
  const prev = document.documentElement.style.cursor;
  document.documentElement.style.cursor = 'none';
  return () => {
    document.documentElement.style.cursor = prev;
  };
}

function waitForRepaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

// ── Element resolution ────────────────────────────────────────────────────────

/**
 * Resolves the DOM element for a given zone, trying three strategies:
 * 1. Zone registry (FeedbackZone components)
 * 2. data-feedback-zone DOM attribute (auto-discovered zones)
 * 3. CSS selector path (pixel-selected elements)
 */
export function resolveTargetElement(
  zoneId: string,
  cssPath: string | undefined,
  zones: Map<string, { element: HTMLElement }>,
): HTMLElement | undefined {
  const registered = zones.get(zoneId)?.element;
  if (registered?.isConnected) return registered;

  const byAttr = document.querySelector<HTMLElement>(
    `[data-feedback-zone="${CSS.escape(zoneId)}"]`,
  );
  if (byAttr) return byAttr;

  if (cssPath) {
    const byPath = document.querySelector<HTMLElement>(cssPath);
    if (byPath) return byPath;
  }

  return undefined;
}

// ── Crop math (pure, unit-tested) ─────────────────────────────────────────────

/**
 * Maps a CSS-pixel rectangle in the viewport to a device-pixel crop rectangle
 * inside a captured frame.
 *
 * The captured frame (`frameW`×`frameH`, device px) corresponds to the visible
 * viewport (`viewportW`×`viewportH`, CSS px). `clip` is in CSS px relative to
 * the viewport (i.e. what `getBoundingClientRect()` returns). The result is
 * clamped to the frame bounds and never smaller than 1×1.
 */
export function computeCropRect(
  frameW: number,
  frameH: number,
  viewportW: number,
  viewportH: number,
  clip: { x: number; y: number; width: number; height: number },
): CropRect {
  const scaleX = viewportW > 0 ? frameW / viewportW : 1;
  const scaleY = viewportH > 0 ? frameH / viewportH : 1;

  // Clamp the clip to the visible viewport before scaling.
  const left = Math.max(0, Math.min(clip.x, viewportW));
  const top = Math.max(0, Math.min(clip.y, viewportH));
  const right = Math.max(left, Math.min(clip.x + clip.width, viewportW));
  const bottom = Math.max(top, Math.min(clip.y + clip.height, viewportH));

  const sx = Math.round(left * scaleX);
  const sy = Math.round(top * scaleY);
  const sw = Math.max(1, Math.min(frameW - sx, Math.round((right - left) * scaleX)));
  const sh = Math.max(1, Math.min(frameH - sy, Math.round((bottom - top) * scaleY)));

  return { sx, sy, sw, sh };
}

// ── Masking (sensitive elements are blacked out in every capture) ─────────────

/** Always masked: opt-in attribute and password inputs. */
export const DEFAULT_MASK_SELECTOR = '[data-feedback-mask], input[type="password"]';

/**
 * Viewport rects (CSS px) of the elements matching the mask selectors. Each
 * covers the element's box and its content, so text or children overflowing
 * the box are masked too.
 */
export function collectMaskRects(extra: string[] = []): ClipRect[] {
  const selector = [DEFAULT_MASK_SELECTOR, ...extra].join(', ');
  const out: ClipRect[] = [];
  document.querySelectorAll(selector).forEach((el) => {
    if (el.closest(WIDGET_SELECTOR)) return;
    const box = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const content = range.getBoundingClientRect?.();
    let { left, top, right, bottom } = box;
    if (content && (content.width > 0 || content.height > 0)) {
      left = Math.min(left, content.left);
      top = Math.min(top, content.top);
      right = Math.max(right, content.right);
      bottom = Math.max(bottom, content.bottom);
    }
    if (right > left && bottom > top) {
      out.push({ x: left, y: top, width: right - left, height: bottom - top });
    }
  });
  return out;
}

/**
 * Maps viewport mask rects (CSS px) into the pixel space of a crop taken from
 * a frame scaled by `scaleX`/`scaleY`. Rects outside the crop are dropped.
 */
export function maskRectsInCrop(
  rects: ClipRect[],
  crop: CropRect,
  scaleX: number,
  scaleY: number,
): ClipRect[] {
  const out: ClipRect[] = [];
  for (const r of rects) {
    // Rounded outwards: a masked pixel row too many beats one too few.
    const x1 = Math.max(0, Math.floor(r.x * scaleX) - crop.sx);
    const y1 = Math.max(0, Math.floor(r.y * scaleY) - crop.sy);
    const x2 = Math.min(crop.sw, Math.ceil((r.x + r.width) * scaleX) - crop.sx);
    const y2 = Math.min(crop.sh, Math.ceil((r.y + r.height) * scaleY) - crop.sy);
    if (x2 > x1 && y2 > y1) out.push({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
  }
  return out;
}

/**
 * Draws `crop` of `source` (a frame of the viewport) onto a new canvas and
 * blacks out the mask rects. Returns a PNG data URL.
 */
function renderCrop(
  source: CanvasImageSource,
  frameW: number,
  frameH: number,
  clip: ClipRect | undefined,
  masks: ClipRect[],
): string {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const crop: CropRect = clip
    ? computeCropRect(frameW, frameH, vw, vh, clip)
    : { sx: 0, sy: 0, sw: frameW, sh: frameH };
  const canvas = document.createElement('canvas');
  canvas.width = crop.sw;
  canvas.height = crop.sh;
  const ctx = canvas.getContext('2d');
  // No canvas → no way to mask: fail rather than leak masked content.
  if (!ctx) throw new Error('No 2d context');
  ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.sw, crop.sh);
  ctx.fillStyle = '#000';
  const scaleX = vw > 0 ? frameW / vw : 1;
  const scaleY = vh > 0 ? frameH / vh : 1;
  for (const m of maskRectsInCrop(masks, crop, scaleX, scaleY)) {
    ctx.fillRect(m.x, m.y, m.width, m.height);
  }
  return canvas.toDataURL('image/png');
}

// ── Scroll offsets (modern-screenshot clones the DOM and loses them) ──────────

const SCROLL_ATTR = 'data-fw-scroll';

/**
 * Tags every scrolled element (and body, for the document scroll) with its
 * offsets so the clone created by modern-screenshot can reproduce them.
 * Returns a cleanup function that removes the tags again.
 */
export function markScrollOffsets(): () => void {
  const marked: Element[] = [];
  const mark = (el: Element, x: number, y: number) => {
    if (!x && !y) return;
    el.setAttribute(SCROLL_ATTR, `${x},${y}`);
    marked.push(el);
  };
  document.querySelectorAll('*').forEach((el) => {
    if (el !== document.documentElement && el !== document.body) {
      mark(el, el.scrollLeft, el.scrollTop);
    }
  });
  // Document scroll: the root clone is <body>, so shift its content.
  mark(
    document.body,
    window.scrollX || document.body.scrollLeft,
    window.scrollY || document.body.scrollTop,
  );
  return () => marked.forEach((el) => el.removeAttribute(SCROLL_ATTR));
}

/**
 * Shifts the content of a cloned, tagged scroll container by its scroll offset.
 * In-flow children get `position: relative` + left/top (works for text and
 * inline children too), positioned children a translate. `fixed` and `sticky`
 * children are left alone: they do not move with the scroll content.
 */
export function applyScrollOffset(clone: Node): void {
  if (!(clone instanceof HTMLElement)) return;
  const attr = clone.getAttribute(SCROLL_ATTR);
  if (!attr) return;
  clone.removeAttribute(SCROLL_ATTR);
  const [x = 0, y = 0] = attr.split(',').map(Number);
  clone.style.overflow = 'hidden';
  Array.from(clone.childNodes).forEach((child) => {
    let el: HTMLElement;
    if (child.nodeType === Node.TEXT_NODE) {
      if (!child.textContent?.trim()) return;
      el = document.createElement('span');
      clone.replaceChild(el, child);
      el.appendChild(child);
    } else if (child instanceof HTMLElement) {
      el = child;
    } else return;
    const pos = el.style.position;
    if (pos === 'fixed' || pos === 'sticky') {
      // The shifted siblings become positioned and would paint over it.
      if (!el.style.zIndex || el.style.zIndex === 'auto') el.style.zIndex = '1';
      return;
    }
    if (!pos || pos === 'static') {
      // important: the clone carries computed inset-block/inset-inline
      // longhands after top/left, which would otherwise reset the offset.
      el.style.position = 'relative';
      el.style.setProperty('left', `${-x}px`, 'important');
      el.style.setProperty('top', `${-y}px`, 'important');
    } else {
      const t = el.style.transform;
      el.style.transform = `translate(${-x}px, ${-y}px)${t && t !== 'none' ? ` ${t}` : ''}`;
    }
  });
}

// ── Offscreen pruning (modern-screenshot copies every computed style of every
//    cloned node, which takes seconds on large pages) ─────────────────────────

const SIZE_ATTR = 'data-fw-size';
/** Extra margin around the viewport so shadows/outlines near the edge survive. */
const PRUNE_MARGIN = 100;

/**
 * Finds the elements that (or whose descendants) intersect the viewport.
 * Children of all other elements are skipped while cloning; those elements
 * stay in the clone as empty boxes of their original size, so the layout of
 * the visible part does not shift. Returns the clone filter and a cleanup.
 */
export function markOffscreen(): { keep: (node: Node) => boolean; cleanup: () => void } {
  const visible = new Set<Element>();
  const all = document.body.querySelectorAll('*');
  all.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (
      (!r.width && !r.height) ||
      r.bottom < -PRUNE_MARGIN ||
      r.right < -PRUNE_MARGIN ||
      r.top > window.innerHeight + PRUNE_MARGIN ||
      r.left > window.innerWidth + PRUNE_MARGIN
    ) {
      return;
    }
    // Fixed/absolute descendants can be visible inside an offscreen parent,
    // so visibility propagates upwards rather than being judged per parent.
    for (let e: Element | null = el; e && !visible.has(e); e = e.parentElement) visible.add(e);
  });

  // Pin the size of the empty boxes (parent visible, element not). Document
  // order visits parents first, so fully kept subtrees cascade to children.
  const sized: Element[] = [];
  const full = new Set<Element>();
  all.forEach((el) => {
    const parent = el.parentElement;
    if (parent && full.has(parent)) {
      visible.add(el);
      full.add(el);
      return;
    }
    if (visible.has(el) || !parent || !visible.has(parent)) return;
    if (!el.firstChild) return;
    const cs = getComputedStyle(el);
    // Inline-level boxes sit on their content's baseline (and inline ones have
    // no size of their own): emptying them would shift the line, so keep them.
    if (cs.display.startsWith('inline') || cs.display === 'contents') {
      visible.add(el);
      full.add(el);
      return;
    }
    el.setAttribute(SIZE_ATTR, `${cs.width};${cs.height}`);
    sized.push(el);
  });

  return {
    keep: (node) => {
      const parent = node.parentElement;
      return !parent || parent === document.body || visible.has(parent);
    },
    cleanup: () => sized.forEach((el) => el.removeAttribute(SIZE_ATTR)),
  };
}

/** Restores the size of a pruned (emptied) clone. */
function applyPrunedSize(clone: Node): void {
  if (!(clone instanceof HTMLElement)) return;
  const attr = clone.getAttribute(SIZE_ATTR);
  if (!attr) return;
  clone.removeAttribute(SIZE_ATTR);
  const [width = '', height = ''] = attr.split(';');
  clone.style.width = width;
  clone.style.height = height;
}

// ── Method 1: modern-screenshot (default) ─────────────────────────────────────

async function captureViaModernScreenshot(cursor: boolean): Promise<string> {
  const hidden = hideWidgets();
  const restoreCur = cursor ? null : hideCursor();
  const unmark = markScrollOffsets();
  await waitForRepaint();
  const pruned = markOffscreen();

  try {
    return await domToPng(document.body, {
      scale: window.devicePixelRatio ?? 1,
      filter: pruned.keep,
      onCloneEachNode: (clone) => {
        applyPrunedSize(clone);
        applyScrollOffset(clone);
      },
      width: window.innerWidth,
      height: window.innerHeight,
    });
  } finally {
    pruned.cleanup();
    unmark();
    restoreCur?.();
    restoreWidgets(hidden);
  }
}

// ── Method 2: Screen Capture API (full page + cropped region) ─────────────────

export function isScreenCaptureSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function' &&
    typeof ImageCapture !== 'undefined'
  );
}

/**
 * Grabs a frame of the current tab via the Screen Capture API. When `clip` is
 * provided (CSS px, viewport-relative) the frame is cropped to that region,
 * yielding a pixel-perfect screenshot of just the selected element.
 */
// Kept open between shots so "add another image" doesn't prompt again.
let liveStream: MediaStream | null = null;

/** Stops the kept screen-capture stream (ends the browser's sharing indicator). */
export function releaseScreenCapture(): void {
  liveStream?.getTracks().forEach((t) => t.stop());
  liveStream = null;
}

async function getCaptureTrack(cursor: boolean): Promise<MediaStreamTrack> {
  const kept = liveStream?.getVideoTracks()[0];
  // The user may have ended sharing via the browser bar in between.
  if (kept?.readyState === 'live') return kept;
  releaseScreenCapture();
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      displaySurface: 'browser',
      ...(cursor ? {} : { cursor: 'never' }),
    },
    preferCurrentTab: true,
    audio: false,
  } as DisplayMediaStreamOptions & MediaStreamConstraints);
  const track = stream.getVideoTracks()[0];
  if (!track) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('No video track');
  }
  liveStream = stream;
  return track;
}

async function captureViaScreenCaptureAPI(
  cursor: boolean,
  clip: ClipRect | undefined,
  masks: ClipRect[],
): Promise<string> {
  const track = await getCaptureTrack(cursor);

  try {
    const imageCapture = new ImageCapture(track);

    const hidden = hideWidgets();
    const restoreCur = cursor ? null : hideCursor();
    let bitmap: ImageBitmap;
    try {
      await waitForRepaint();
      bitmap = await imageCapture.grabFrame();
    } finally {
      restoreCur?.();
      restoreWidgets(hidden);
    }

    return renderCrop(bitmap, bitmap.width, bitmap.height, clip, masks);
  } catch (err) {
    releaseScreenCapture();
    throw err;
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

function isUserAbort(err: unknown): boolean {
  return err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError');
}

/** Scrolls an element into view if it lies (partly) outside the viewport. */
async function ensureInViewport(el: HTMLElement): Promise<void> {
  const r = el.getBoundingClientRect();
  const offscreen =
    r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth;
  if (offscreen) {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    await waitForRepaint();
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Longest edge of added images; matches a full-page capture on a retina screen. */
export const MAX_IMAGE_EDGE = 2560;

/** Scales `width`×`height` down (never up) so the longest edge fits `maxEdge`. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Converts an image file (any browser-decodable format) to a PNG data URL,
 * downscaled to `maxEdge` so huge photos don't bloat the webhook payload.
 */
export async function blobToPngDataUrl(blob: Blob, maxEdge = MAX_IMAGE_EDGE): Promise<string> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2d context');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Crops a full-viewport PNG data URL and blacks out the masks. */
async function cropDataUrl(
  dataUrl: string,
  clip: ClipRect | undefined,
  masks: ClipRect[],
): Promise<string> {
  if (!clip && masks.length === 0) return dataUrl;
  const img = await loadImage(dataUrl);
  return renderCrop(img, img.width, img.height, clip, masks);
}

export async function captureScreenshot(options: ScreenshotOptions = {}): Promise<string> {
  const { targetEl, cursor = false, pixelPerfect = false, mask = [] } = options;
  // Let the UI state that triggered the capture (e.g. the "capturing…" bar)
  // render first, so hideWidgets() catches it. Well within user activation.
  await waitForRepaint();

  // Resolve the crop region (viewport-relative CSS px): explicit clip wins,
  // otherwise derive it from the target element (scrolling it into view first).
  let clip = options.clip;
  if (!clip && targetEl) {
    await ensureInViewport(targetEl);
    const rect = targetEl.getBoundingClientRect();
    clip = { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  }

  // Measured after any scrolling above; the capture itself does not scroll.
  const masks = collectMaskRects(mask);

  // Opt-in: pixel-perfect capture of the tab, cropped to the selection.
  if (pixelPerfect && isScreenCaptureSupported()) {
    try {
      return await captureViaScreenCaptureAPI(cursor, clip, masks);
    } catch (err) {
      if (!isUserAbort(err)) {
        console.warn(
          '[feedback-widget] Screen Capture API failed, falling back to DOM render:',
          err,
        );
      }
      // fall through to modern-screenshot
    }
  }

  // Default: re-render the DOM (no permission needed).
  const full = await captureViaModernScreenshot(cursor);
  return cropDataUrl(full, clip, masks);
}
