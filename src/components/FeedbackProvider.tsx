import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { FeedbackCtx } from '../context/FeedbackContext.js';
import type {
  FeedbackProviderConfig,
  FeedbackContextValue,
  ResolvedConfig,
  ZoneRegistration,
  ZoneInfo,
  WidgetPhase,
} from '../types.js';
import { FeedbackWidget } from './FeedbackWidget.js';
import { startAutoDiscovery } from './AutoDiscovery.js';
import {
  captureScreenshot,
  releaseScreenCapture,
  resolveTargetElement,
} from '../utils/screenshot.js';
import { resolveMessages } from '../i18n.js';
import { isDarkTheme, resolveColors } from '../theme.js';
import type { FeedbackType, FeedbackTypeOption, ClipRect, FeedbackField } from '../types.js';

interface FeedbackProviderProps extends FeedbackProviderConfig {
  children: ReactNode;
}

export function FeedbackProvider({
  children,
  webhookUrl,
  projectId = 'default',
  user = null,
  custom = {},
  types = ['bug', 'feature', 'general'],
  retry,
  selectionMode = 'hybrid',
  autoDiscovery = true,
  screenshot = false,
  screenshotCursor = false,
  collectContact = false,
  fields = [],
  position = 'bottom-right',
  theme = 'auto',
  colors,
  darkColors,
  locale = 'en',
  messages,
  showType = true,
  showUrl = true,
  onSuccess,
  onError,
  secret,
  trigger,
}: FeedbackProviderProps) {
  const [zones, setZones] = useState<Map<string, ZoneRegistration>>(new Map());
  const [phase, setPhase] = useState<WidgetPhase>('idle');
  const [selectedZone, setSelectedZone] = useState<ZoneInfo | null>(null);

  // Draft lives here (not in the modal) so it survives the modal unmounting
  // during capture and SPA page navigation between captures.
  const firstType =
    (types[0] && (typeof types[0] === 'string' ? types[0] : types[0].id)) ?? 'general';
  const [draftType, setDraftType] = useState<FeedbackType>(firstType);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [screenshots, setScreenshots] = useState<string[]>([]);
  // URL of the page the feedback is about, captured when the widget opens so it
  // survives SPA navigation between opening and submitting.
  const [pageUrl, setPageUrl] = useState('');
  // Opt-in Screen Capture (one permission prompt per feedback session).
  const [pixelPerfect, setPixelPerfect] = useState(false);
  useEffect(() => releaseScreenCapture, []);

  // Flexible form schema: optional contact fields (sugar) + app-defined fields.
  const resolvedFields = useMemo<FeedbackField[]>(() => {
    const contact: FeedbackField[] = collectContact
      ? [
          {
            name: 'name',
            label: 'Name',
            type: 'text',
            mapTo: 'name',
            placeholder: 'Dein Name',
            defaultValue: user?.name ?? '',
          },
          {
            name: 'email',
            label: 'E-Mail',
            type: 'email',
            mapTo: 'email',
            placeholder: 'du@example.com',
            defaultValue: user?.email ?? '',
          },
        ]
      : [];
    return [...contact, ...fields];
  }, [collectContact, fields, user]);

  const initialFieldValues = useCallback((): Record<string, string> => {
    const v: Record<string, string> = {};
    for (const f of resolvedFields) v[f.name] = f.defaultValue ?? '';
    return v;
  }, [resolvedFields]);

  const [fieldValues, setFieldValues] = useState<Record<string, string>>(initialFieldValues);
  const setFieldValue = useCallback((name: string, value: string) => {
    setFieldValues((prev) => ({ ...prev, [name]: value }));
  }, []);

  // Always-current zones map for capture invoked from event handlers.
  const zonesRef = useRef(zones);
  useEffect(() => {
    zonesRef.current = zones;
  }, [zones]);

  const registerZone = useCallback((zone: ZoneRegistration) => {
    setZones((prev) => {
      const next = new Map(prev);
      next.set(zone.id, zone);
      return next;
    });
  }, []);

  const unregisterZone = useCallback((id: string) => {
    setZones((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }, []);

  // Auto-discovery via MutationObserver
  useEffect(() => {
    if (!autoDiscovery) return;
    return startAutoDiscovery(document, registerZone, unregisterZone);
  }, [autoDiscovery, registerZone, unregisterZone]);

  // Captures a screenshot for the given selection (or full page) and appends it,
  // then opens the form. Invoked from click handlers so getDisplayMedia keeps
  // its required user activation.
  const confirmSelection = useCallback(
    async (zone?: ZoneInfo | null, clip?: ClipRect) => {
      if (zone !== undefined) setSelectedZone(zone);
      const effectiveZone = zone === undefined ? selectedZone : zone;

      if (!screenshot) {
        setPhase('form');
        return;
      }

      setPhase('capturing');
      try {
        // A clip (free region) takes priority over resolving the zone's element.
        const targetEl = clip
          ? undefined
          : effectiveZone
            ? resolveTargetElement(effectiveZone.id, effectiveZone.cssPath, zonesRef.current)
            : undefined;
        const data = await captureScreenshot({
          ...(clip !== undefined && { clip }),
          ...(targetEl !== undefined && { targetEl }),
          cursor: screenshotCursor,
          pixelPerfect,
        });
        setScreenshots((prev) => [...prev, data]);
      } catch (err) {
        console.warn('[feedback-widget] Screenshot failed:', err);
      }
      setPhase('form');
    },
    [selectedZone, screenshot, screenshotCursor, pixelPerfect],
  );

  const openWidget = useCallback(() => {
    // Capture the page URL at the start of the feedback session, before any
    // SPA navigation can change window.location.
    if (typeof window !== 'undefined') setPageUrl(window.location.href);
    // Skip selection phase when there's nothing to select.
    if (selectionMode === 'none') {
      void confirmSelection(null);
    } else {
      setSelectedZone(null);
      setPhase('selecting');
    }
  }, [selectionMode, confirmSelection]);

  // "Weiteres Bild": keep the draft + collected screenshots, go capture another.
  const addAnotherScreenshot = useCallback(() => {
    if (selectionMode === 'none') {
      void confirmSelection(null);
      return;
    }
    setSelectedZone(null);
    setPhase('selecting');
  }, [selectionMode, confirmSelection]);

  // Open the form straight away, no screenshot captured.
  const skipSelection = useCallback(() => {
    if (typeof window !== 'undefined') setPageUrl(window.location.href);
    setSelectedZone(null);
    setPhase('form');
  }, []);

  const updateScreenshotAt = useCallback((index: number, dataUrl: string) => {
    setScreenshots((prev) => prev.map((s, i) => (i === index ? dataUrl : s)));
  }, []);

  const removeScreenshotAt = useCallback((index: number) => {
    setScreenshots((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const addScreenshot = useCallback((dataUrl: string) => {
    setScreenshots((prev) => [...prev, dataUrl]);
  }, []);

  const closeWidget = useCallback(() => {
    releaseScreenCapture();
    setPhase('idle');
    setSelectedZone(null);
    setDraftTitle('');
    setDraftDescription('');
    setFieldValues(initialFieldValues());
    setDraftType(firstType);
    setScreenshots([]);
  }, [firstType, initialFieldValues]);

  const resolvedMessages = useMemo(() => resolveMessages(locale, messages), [locale, messages]);
  const dark = isDarkTheme(theme);
  const resolvedColors = useMemo(
    () => resolveColors(dark, colors, darkColors),
    [dark, colors, darkColors],
  );

  const resolvedTypes = useMemo(
    () =>
      types.map((t): Required<FeedbackTypeOption> => {
        const o = typeof t === 'string' ? { id: t } : t;
        const builtIn = (['bug', 'feature', 'general'] as const).find((b) => b === o.id);
        const label = o.label ?? (builtIn ? resolvedMessages.typesLong[builtIn] : o.id);
        return {
          id: o.id,
          label,
          shortLabel: o.shortLabel ?? (builtIn ? resolvedMessages.types[builtIn] : label),
          icon: o.icon ?? '',
        };
      }),
    [types, resolvedMessages],
  );

  const config = useMemo<ResolvedConfig>(
    () => ({
      webhookUrl,
      projectId,
      user,
      custom,
      types: resolvedTypes,
      retry,
      selectionMode,
      screenshot,
      fields: resolvedFields,
      position,
      theme,
      dark,
      colors: resolvedColors,
      messages: resolvedMessages,
      showType,
      showUrl,
      onSuccess,
      onError,
      secret,
    }),
    [
      webhookUrl,
      projectId,
      user,
      custom,
      resolvedTypes,
      retry,
      selectionMode,
      screenshot,
      resolvedFields,
      position,
      theme,
      dark,
      resolvedColors,
      resolvedMessages,
      showType,
      showUrl,
      onSuccess,
      onError,
      secret,
    ],
  );

  const value: FeedbackContextValue = useMemo(
    () => ({
      config,
      zones,
      registerZone,
      unregisterZone,
      phase,
      openWidget,
      confirmSelection,
      addAnotherScreenshot,
      skipSelection,
      closeWidget,
      selectedZone,
      setSelectedZone,
      pageUrl,
      pixelPerfect,
      setPixelPerfect,
      draftType,
      setDraftType,
      draftTitle,
      setDraftTitle,
      draftDescription,
      setDraftDescription,
      fieldValues,
      setFieldValue,
      screenshots,
      updateScreenshotAt,
      removeScreenshotAt,
      addScreenshot,
    }),
    [
      config,
      zones,
      registerZone,
      unregisterZone,
      phase,
      openWidget,
      confirmSelection,
      addAnotherScreenshot,
      skipSelection,
      closeWidget,
      selectedZone,
      pageUrl,
      pixelPerfect,
      draftType,
      draftTitle,
      draftDescription,
      fieldValues,
      setFieldValue,
      screenshots,
      updateScreenshotAt,
      removeScreenshotAt,
      addScreenshot,
    ],
  );

  return (
    <FeedbackCtx.Provider value={value}>
      {children}
      <FeedbackWidget {...(trigger !== undefined && { trigger })} />
    </FeedbackCtx.Provider>
  );
}
