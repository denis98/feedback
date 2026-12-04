import React, { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useFeedbackContext } from '../context/FeedbackContext.js';
import { FeedbackModal } from './FeedbackModal.js';
import { RegionSelector } from './RegionSelector.js';
import { isScreenCaptureSupported } from '../utils/screenshot.js';
import { format } from '../i18n.js';
import type { Messages } from '../i18n.js';
import type {
  FeedbackColors,
  FeedbackType,
  FeedbackTypeOption,
  Position,
  TriggerRenderProps,
} from '../types.js';

interface FeedbackWidgetProps {
  trigger?: ((props: TriggerRenderProps) => ReactNode) | null;
}

const POSITION_STYLES: Record<Position, React.CSSProperties> = {
  'bottom-right': { bottom: '24px', right: '24px' },
  'bottom-left': { bottom: '24px', left: '24px' },
  'top-right': { top: '24px', right: '24px' },
  'top-left': { top: '24px', left: '24px' },
};

// Floating pill at the bottom centre, shared by the selection and capturing bars.
const BAR_STYLE: React.CSSProperties = {
  position: 'fixed',
  bottom: '24px',
  left: '50%',
  transform: 'translateX(-50%)',
  zIndex: 9998,
  display: 'flex',
  alignItems: 'center',
  padding: '10px 20px',
  borderRadius: '999px',
  color: '#ffffff',
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: '14px',
  boxShadow: '0 4px 24px rgba(0,0,0,0.4)',
  whiteSpace: 'nowrap',
};

export function FeedbackWidget({ trigger }: FeedbackWidgetProps) {
  const {
    phase,
    openWidget,
    cancelSelection,
    confirmSelection,
    skipSelection,
    config,
    selectedZone,
    setDraftType,
    pixelPerfect,
    setPixelPerfect,
  } = useFeedbackContext();

  const m = config.messages;

  const c = config.colors;
  const barStyle = { ...BAR_STYLE, backgroundColor: config.dark ? '#1f2937' : '#1e293b' };

  // ── Keyboard: Escape leaves selection; focus moves into the bar and back ──
  const barActionRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (phase !== 'selecting') return;
    barActionRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelSelection();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [phase, cancelSelection]);

  // Remember what had focus while idle, to return there after closing.
  const lastFocus = useRef<{ el: HTMLElement; keyboard: boolean } | null>(null);
  const [focusTriggerType, setFocusTriggerType] = useState<string | null>(null);
  useEffect(() => {
    if (phase !== 'idle') return;
    // Last input was a key (vs. pointer): decides whether focus is restored visibly.
    let keyboard = false;
    const onKey = () => (keyboard = true);
    const onPointer = () => (keyboard = false);
    const onFocusIn = (e: FocusEvent) => {
      const el = e.composedPath()[0];
      if (el instanceof HTMLElement) lastFocus.current = { el, keyboard };
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [phase]);
  const prevPhase = useRef(phase);
  useEffect(() => {
    const was = prevPhase.current;
    prevPhase.current = phase;
    if (phase !== 'idle' || was === 'idle') return;
    const last = lastFocus.current;
    if (!last) return;
    if (last.el.isConnected) last.el.focus();
    // The default trigger was re-created: refocus the same type button, but
    // only for keyboard users (focus would pop the type picker open on mouse).
    else if (last.keyboard) setFocusTriggerType(last.el.dataset['fwType'] ?? '');
  }, [phase]);

  // Open the widget pre-selected to a feedback type.
  const openWithType = (t: FeedbackType) => {
    setDraftType(t);
    openWidget();
  };

  // ── Floating trigger button (idle) ─────────────────────────────────────
  const triggerElement: ReactNode =
    phase !== 'idle' ? null : trigger === null ? null : trigger !== undefined ? ( // hide while active
      trigger({ open: openWidget })
    ) : (
      <DefaultTrigger
        colors={c}
        positionStyle={POSITION_STYLES[config.position]}
        types={config.types}
        messages={m}
        onOpen={openWidget}
        onPick={openWithType}
        focusType={focusTriggerType}
        onFocused={() => setFocusTriggerType(null)}
      />
    );

  // ── Selection bar (selecting phase) ────────────────────────────────────
  const selectionBar: ReactNode =
    phase === 'selecting' ? (
      <div data-feedback-widget style={{ ...barStyle, gap: '12px' }}>
        {selectedZone ? (
          <>
            <span>{format(m.selection.selected, { label: selectedZone.label })}</span>
            <button
              ref={barActionRef}
              type="button"
              onClick={() => confirmSelection()}
              style={selectionActionBtn('#22c55e')}
            >
              {m.selection.continue}
            </button>
            <button
              type="button"
              onClick={() => confirmSelection(null)}
              style={selectionActionBtn('#64748b')}
            >
              {m.selection.clearSelection}
            </button>
          </>
        ) : (
          <>
            <span>{m.selection.prompt}</span>
            <button
              ref={barActionRef}
              type="button"
              onClick={() => confirmSelection(null)}
              style={selectionActionBtn(c.primary, c.onPrimary)}
            >
              {config.screenshot ? m.selection.fullScreen : m.selection.skip}
            </button>
            {config.screenshot && (
              <button type="button" onClick={skipSelection} style={selectionActionBtn('#64748b')}>
                {m.selection.withoutScreenshot}
              </button>
            )}
          </>
        )}
        {config.screenshot && isScreenCaptureSupported() && (
          <label
            title={m.selection.pixelPerfectHint}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={pixelPerfect}
              onChange={(e) => setPixelPerfect(e.target.checked)}
            />
            {m.selection.pixelPerfect}
          </label>
        )}
        <button
          type="button"
          onClick={cancelSelection}
          aria-label={m.selection.cancel}
          style={{
            background: 'none',
            border: 'none',
            color: '#94a3b8',
            cursor: 'pointer',
            fontSize: '16px',
            padding: '0 4px',
            lineHeight: 1,
          }}
        >
          ✕
        </button>
      </div>
    ) : null;

  // ── Capturing indicator ────────────────────────────────────────────────
  const capturingBar: ReactNode =
    phase === 'capturing' ? (
      <div data-feedback-widget style={{ ...barStyle, gap: '10px' }}>
        {m.capturing}
      </div>
    ) : null;

  return (
    <>
      {triggerElement}
      {selectionBar}
      {capturingBar}
      {/* Element click + drag-to-select region, active during selecting phase */}
      <RegionSelector />
      {/* Modal only in form phase */}
      {phase === 'form' && <FeedbackModal />}
    </>
  );
}

// Floating trigger that expands on hover into one button per feedback type.
function DefaultTrigger({
  colors,
  positionStyle,
  types,
  messages,
  onOpen,
  onPick,
  focusType,
  onFocused,
}: {
  colors: FeedbackColors;
  positionStyle: React.CSSProperties;
  types: Required<FeedbackTypeOption>[];
  messages: Messages;
  onOpen: () => void;
  onPick: (t: FeedbackType) => void;
  /** Expand and focus this type's button ('' = the first). */
  focusType: string | null;
  onFocused: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  // Keyboard focus on the pill swaps it for the type buttons: move focus along
  // to a type button instead of losing it with the unmounted pill.
  const focusAfterExpand = useRef<string | null>(null);
  const suppressExpand = useRef(false);

  useEffect(() => {
    if (focusType === null) return;
    focusAfterExpand.current = focusType;
    setExpanded(true);
    onFocused();
  }, [focusType, onFocused]);

  useEffect(() => {
    const want = focusAfterExpand.current;
    if (!expanded || want === null) return;
    focusAfterExpand.current = null;
    const buttons = Array.from(groupRef.current?.querySelectorAll('button') ?? []);
    (buttons.find((b) => b.dataset['fwType'] === want) ?? buttons[0])?.focus();
  }, [expanded]);

  // After Escape: focus the pill again without re-expanding.
  useEffect(() => {
    if (!expanded && suppressExpand.current) pillRef.current?.focus();
  }, [expanded]);

  // The outer wrapper stays mounted across the collapsed↔expanded swap so its
  // onMouseLeave keeps firing while the inner content (pill ↔ type container)
  // is replaced.
  return (
    <div
      data-feedback-widget
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => {
        const group = groupRef.current;
        const root = group?.getRootNode() as Document | ShadowRoot | undefined;
        if (!group?.contains(root?.activeElement ?? null)) setExpanded(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setExpanded(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !expanded) return;
        suppressExpand.current = true;
        setExpanded(false);
      }}
      style={{
        position: 'fixed',
        ...positionStyle,
        zIndex: 9998,
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      {expanded ? (
        // Container that replaces the hovered Feedback button: one button per
        // type, grouped side by side as a segmented control.
        <div
          ref={groupRef}
          role="group"
          aria-label={messages.trigger.chooseType}
          style={typeContainer(colors)}
        >
          {types.map((t, i) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onPick(t.id)}
              data-fw-type={t.id}
              aria-label={format(messages.trigger.typeAria, { type: t.label })}
              title={t.label}
              style={typeSegment(colors, i > 0)}
            >
              {t.icon && (
                <span aria-hidden="true" style={{ fontSize: '20px', lineHeight: 1 }}>
                  {t.icon}
                </span>
              )}
              <span>{t.shortLabel}</span>
            </button>
          ))}
        </div>
      ) : (
        <button
          ref={pillRef}
          type="button"
          data-fw-trigger
          onClick={onOpen}
          onFocus={() => {
            if (suppressExpand.current) {
              suppressExpand.current = false;
              return;
            }
            focusAfterExpand.current = '';
            setExpanded(true);
          }}
          aria-label={messages.trigger.openAria}
          style={triggerPill(colors)}
        >
          {messages.trigger.open}
        </button>
      )}
    </div>
  );
}

function triggerPill(c: FeedbackColors): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '10px 16px',
    borderRadius: '999px',
    border: 'none',
    backgroundColor: c.primary,
    color: c.onPrimary,
    fontWeight: 600,
    fontSize: '14px',
    cursor: 'pointer',
    boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
    whiteSpace: 'nowrap',
  };
}

function typeContainer(c: FeedbackColors): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'stretch',
    borderRadius: '16px',
    overflow: 'hidden',
    backgroundColor: c.background,
    boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
  };
}

function typeSegment(c: FeedbackColors, withDivider: boolean): React.CSSProperties {
  return {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '12px 18px',
    minWidth: '76px',
    border: 'none',
    borderLeft: withDivider ? `1px solid ${c.border}` : 'none',
    backgroundColor: 'transparent',
    color: c.text,
    fontWeight: 600,
    fontSize: '13px',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };
}

function selectionActionBtn(bg: string, fg = '#fff'): React.CSSProperties {
  return {
    padding: '5px 12px',
    borderRadius: '6px',
    border: 'none',
    backgroundColor: bg,
    color: fg,
    fontWeight: 600,
    fontSize: '13px',
    cursor: 'pointer',
  };
}
