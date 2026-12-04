import React, { useEffect, useRef, useState, useCallback } from 'react';
import { format } from '../i18n.js';
import { tint } from '../theme.js';
import type { Messages } from '../i18n.js';

/**
 * Inline screenshot annotator (left pane of the feedback dialog).
 *
 * Shows the screenshot as large as the pane allows and lets the user mark it
 * up: freehand pen or rectangle, in a choice of colours, with undo / clear.
 * After every change the annotations are flattened onto the image and passed
 * to `onChange` as a PNG data URL. Remount (key) it to load a different image.
 *
 * Dependency-free: a single <canvas> sized to the image's natural resolution
 * (so the export stays full-res) and scaled down for display.
 */

type Tool = 'pen' | 'rect' | 'redact';

interface Point {
  x: number;
  y: number;
}

type Shape =
  | { type: 'pen'; color: string; width: number; points: Point[] }
  | { type: 'rect' | 'redact'; color: string; width: number; start: Point; end: Point };

const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#111827', '#ffffff'];
const DEFAULT_COLOR = '#ef4444';

interface ScreenshotAnnotatorProps {
  src: string;
  /** Accent for the active tool. */
  primary: string;
  messages: Messages;
  onChange: (dataUrl: string) => void;
}

export function ScreenshotAnnotator({
  src,
  primary,
  messages,
  onChange,
}: ScreenshotAnnotatorProps) {
  const m = messages.annotator;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef<Shape | null>(null);

  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<string>(DEFAULT_COLOR);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [ready, setReady] = useState(false);
  // onChange feeds the flattened image back as `src`; the base image must stay
  // the one loaded at mount, or the strokes would be drawn twice.
  const baseSrc = useRef(src);
  const changed = useRef(false);

  // Stroke width in image-pixel space, scaled to the image so it reads well on
  // both small and large screenshots.
  const strokeWidth = useCallback(() => {
    const c = canvasRef.current;
    return c ? Math.max(2, Math.round(c.width / 320)) : 3;
  }, []);

  const drawShape = (ctx: CanvasRenderingContext2D, s: Shape) => {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (s.type === 'pen') {
      const [first, ...rest] = s.points;
      if (!first) return;
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      for (const pt of rest) ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    } else {
      const x = Math.min(s.start.x, s.end.x);
      const y = Math.min(s.start.y, s.end.y);
      const w = Math.abs(s.end.x - s.start.x);
      const h = Math.abs(s.end.y - s.start.y);
      if (s.type === 'redact') {
        // Opaque fill: the covered pixels are gone once the image is flattened.
        ctx.fillStyle = '#000';
        ctx.fillRect(x, y, w, h);
      } else ctx.strokeRect(x, y, w, h);
    }
  };

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const s of shapes) drawShape(ctx, s);
    if (drawingRef.current) drawShape(ctx, drawingRef.current);
  }, [shapes]);

  // Load the image and size the canvas to its natural resolution.
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
      }
      setReady(true);
    };
    img.src = baseSrc.current;
  }, []);

  useEffect(() => {
    redraw();
  }, [redraw, ready]);

  // Hand the flattened image to the parent after the user changed the shapes.
  useEffect(() => {
    if (!ready || !changed.current) return;
    const canvas = canvasRef.current;
    if (canvas) onChange(canvas.toDataURL('image/png'));
  }, [shapes, ready, onChange]);

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toCanvasCoords(e);
    const width = strokeWidth();
    drawingRef.current =
      tool === 'pen'
        ? { type: 'pen', color, width, points: [p] }
        : { type: tool, color, width, start: p, end: p };
    redraw();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = drawingRef.current;
    if (!cur) return;
    const p = toCanvasCoords(e);
    if (cur.type === 'pen') cur.points.push(p);
    else cur.end = p;
    redraw();
  };

  const onPointerUp = () => {
    const cur = drawingRef.current;
    if (!cur) return;
    drawingRef.current = null;
    // Ignore zero-length pen strokes / zero-area rects.
    const meaningful =
      cur.type === 'pen'
        ? cur.points.length > 1
        : Math.abs(cur.end.x - cur.start.x) > 2 || Math.abs(cur.end.y - cur.start.y) > 2;
    if (meaningful) {
      changed.current = true;
      setShapes((prev) => [...prev, cur]);
    } else redraw();
  };

  const handleUndo = () => {
    changed.current = true;
    setShapes((prev) => prev.slice(0, -1));
  };
  const handleClear = () => {
    changed.current = true;
    setShapes([]);
  };

  const s = getStyles(primary);

  return (
    <div style={s.root} role="group" aria-label={m.title}>
      <div style={s.toolbar}>
        <div style={s.group}>
          <button
            type="button"
            onClick={() => setTool('pen')}
            aria-pressed={tool === 'pen'}
            style={{ ...s.toolBtn, ...(tool === 'pen' ? s.toolBtnActive : {}) }}
            title={m.penTitle}
          >
            {m.pen}
          </button>
          <button
            type="button"
            onClick={() => setTool('rect')}
            aria-pressed={tool === 'rect'}
            style={{ ...s.toolBtn, ...(tool === 'rect' ? s.toolBtnActive : {}) }}
            title={m.rectTitle}
          >
            {m.rect}
          </button>
          <button
            type="button"
            onClick={() => setTool('redact')}
            aria-pressed={tool === 'redact'}
            style={{ ...s.toolBtn, ...(tool === 'redact' ? s.toolBtnActive : {}) }}
            title={m.redactTitle}
          >
            {m.redact}
          </button>
        </div>

        <div style={s.group}>
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={format(m.color, { color: c })}
              aria-pressed={color === c}
              style={{
                ...s.swatch,
                backgroundColor: c,
                outline: color === c ? '2px solid #fff' : '1px solid rgba(255,255,255,0.4)',
                outlineOffset: color === c ? '1px' : '0',
              }}
            />
          ))}
        </div>

        <div style={s.group}>
          <button
            type="button"
            onClick={handleUndo}
            disabled={shapes.length === 0}
            style={s.actionBtn}
            title={m.undoTitle}
          >
            {m.undo}
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={shapes.length === 0}
            style={s.actionBtn}
            title={m.clearTitle}
          >
            {m.clear}
          </button>
        </div>
      </div>

      <div style={s.canvasArea}>
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
          style={s.canvas}
          data-testid="feedback-annotator-canvas"
        />
      </div>
    </div>
  );
}

function getStyles(primary: string) {
  return {
    root: {
      flex: 1,
      minHeight: 0,
      display: 'flex',
      flexDirection: 'column' as const,
      borderRadius: '8px',
      overflow: 'hidden',
      backgroundColor: '#0f172a',
    },
    toolbar: {
      display: 'flex',
      alignItems: 'center',
      gap: '16px',
      flexWrap: 'wrap' as const,
      padding: '8px 12px',
      backgroundColor: '#111827',
      borderBottom: '1px solid #374151',
    },
    group: { display: 'flex', alignItems: 'center', gap: '6px' },
    toolBtn: {
      padding: '6px 12px',
      borderRadius: '6px',
      border: '1px solid #374151',
      background: '#1f2937',
      color: '#f9fafb',
      cursor: 'pointer',
      fontSize: '13px',
      fontWeight: 500,
    },
    toolBtnActive: {
      // Shorthands like the base style: React drops a longhand on toggle-off,
      // which would also wipe the colour set by the shorthand.
      border: `1px solid ${primary}`,
      background: tint(primary, '#1f2937', 35),
      color: '#ffffff',
    },
    swatch: {
      width: '22px',
      height: '22px',
      borderRadius: '50%',
      border: 'none',
      cursor: 'pointer',
      padding: 0,
    },
    actionBtn: {
      padding: '6px 10px',
      borderRadius: '6px',
      border: '1px solid #374151',
      background: '#1f2937',
      color: '#f9fafb',
      cursor: 'pointer',
      fontSize: '13px',
    },
    canvasArea: {
      flex: 1,
      minHeight: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      padding: '12px',
    },
    canvas: {
      maxWidth: '100%',
      maxHeight: '100%',
      display: 'block',
      touchAction: 'none' as const,
      cursor: 'crosshair',
      boxShadow: '0 10px 40px rgba(0,0,0,0.5)',
      backgroundColor: '#fff',
    },
  };
}
