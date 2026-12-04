import type { ReactNode } from 'react';
import type { DeepPartial, Messages } from './i18n.js';
import type { DiagnosticEntry } from './utils/diagnostics.js';

export type { DiagnosticEntry };

/** Built-in types, or any id of your own (see FeedbackTypeOption). */
// `string & {}` keeps editor autocompletion for the built-in ids.
export type FeedbackType = 'bug' | 'feature' | 'general' | (string & {});

/**
 * A feedback type with its own wording. Built-in ids take their labels and
 * icon from the locale unless overridden here; a custom id should set `label`.
 */
export interface FeedbackTypeOption {
  /** Sent as `payload.type`. */
  id: FeedbackType;
  /** Label in the form's type selector. Default: built-in label, else `id`. */
  label?: string;
  /** Label on the floating trigger. Default: built-in short label, else `label`. */
  shortLabel?: string;
  /** Optional emoji or short text shown before the label. Default: none. */
  icon?: string;
}

export type SelectionMode = 'zone' | 'pixel' | 'hybrid' | 'region' | 'none';

/** A viewport-relative rectangle in CSS pixels. */
export interface ClipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Theme = 'light' | 'dark' | 'auto';

/** Widget colours (any CSS colour). See `colors` / `darkColors`. */
export interface FeedbackColors {
  /** Brand colour: trigger, primary buttons, selected type, links, focus marks. */
  primary: string;
  /** Text on `primary`. */
  onPrimary: string;
  /** Dialog and type-picker background. */
  background: string;
  text: string;
  /** Hints, placeholders, secondary text. */
  mutedText: string;
  border: string;
  /** Inputs and secondary buttons. */
  inputBackground: string;
}

export type Position = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export interface ZoneInfo {
  id: string;
  label: string;
  cssPath?: string;
  meta?: Record<string, unknown>;
}

/**
 * A configurable form field. Lets each embedding application define its own
 * data to collect — a flexible schema rather than hardcoded fields.
 */
export interface FeedbackField {
  /** Key used in the payload (under `custom`, unless `mapTo` is set). */
  name: string;
  label: string;
  type?: 'text' | 'email' | 'textarea' | 'select';
  required?: boolean;
  placeholder?: string;
  /** Options for `type: 'select'`. */
  options?: { value: string; label: string }[];
  /** Map the value into `payload.user` instead of `payload.custom`. */
  mapTo?: 'name' | 'email' | 'id';
  /** Prefill value (e.g. from the host app's known user). */
  defaultValue?: string;
  /**
   * Submit the (prefilled) value with the payload but don't render an input.
   * Useful for passing known contact data along silently. Hidden fields skip
   * validation. Default: false.
   */
  hidden?: boolean;
}

export interface FeedbackContext {
  url: string;
  userAgent: string;
  viewport: { width: number; height: number };
  timestamp: string;
  locale: string;
}

export interface UserInfo {
  id?: string;
  email?: string;
  name?: string;
}

export interface WebhookPayload {
  projectId: string;
  feedbackId: string;
  type: FeedbackType;
  title: string;
  description: string;
  zone: ZoneInfo | null;
  context: FeedbackContext;
  user: UserInfo | null;
  /** First screenshot (backward-compatible). Equals screenshots[0] or null. */
  screenshot: string | null;
  /** All attached screenshots (base64 PNG data URLs). */
  screenshots: string[];
  custom: Record<string, unknown>;
  /**
   * What happened before the feedback was opened (console warnings/errors,
   * uncaught errors, failed requests, navigations), oldest first. Empty when
   * `diagnostics` is off or the submitter unticked it.
   */
  diagnostics: DiagnosticEntry[];
}

export interface WebhookResponse {
  ticketId?: string;
  ticketUrl?: string;
  message?: string;
}

export interface RetryConfig {
  maxRetries: number;
  baseDelay: number;
  maxDelay: number;
  backoffFactor: number;
}

export interface ZoneRegistration {
  id: string;
  label: string;
  element: HTMLElement;
  meta?: Record<string, unknown>;
}

export type WidgetPhase = 'idle' | 'selecting' | 'capturing' | 'form';

export interface TriggerRenderProps {
  open: () => void;
}

export interface FeedbackProviderConfig {
  webhookUrl: string;
  projectId?: string;
  user?: UserInfo | null;
  custom?: Record<string, unknown>;
  /** Types offered, in order; the first is preselected. Default: bug, feature, general. */
  types?: (FeedbackType | FeedbackTypeOption)[];
  retry?: Partial<RetryConfig>;
  selectionMode?: SelectionMode;
  autoDiscovery?: boolean;
  screenshot?: boolean;
  /** Include mouse cursor in screenshot. Default: false. Only affects Screen Capture API. */
  screenshotCursor?: boolean;
  /**
   * CSS selectors of elements to black out in every screenshot, in addition
   * to `[data-feedback-mask]` and password inputs (always masked).
   */
  mask?: string[];
  /**
   * Show optional name + email fields in the form so anonymous submitters can
   * leave contact details (to be thanked / followed up by email). Prefilled
   * from `user` when provided. Default: false.
   *
   * Sugar for two `fields` ({name→name}, {email→email}); for anything beyond
   * name/email use `fields` directly.
   */
  collectContact?: boolean;
  /**
   * Flexible form schema — extra fields rendered in the form. Each app can
   * declare whatever data it wants to collect. Values land in `payload.custom`
   * (or `payload.user` when `mapTo` is set).
   */
  fields?: FeedbackField[];
  position?: Position;
  theme?: Theme;
  /**
   * Colour overrides for light mode. `primary`/`onPrimary` also apply in dark
   * mode unless `darkColors` sets them.
   */
  colors?: Partial<FeedbackColors>;
  /** Colour overrides for dark mode (`theme="dark"`, or `auto` on a dark system). */
  darkColors?: Partial<FeedbackColors>;
  /**
   * Selects the built-in message pack: `'en'` (default) or `'de'`. Unknown
   * locales fall back to English. Combine with `messages` to add languages.
   */
  locale?: string;
  /**
   * Override individual UI strings (deep-merged onto the `locale` pack). Pass a
   * full {@link Messages} object under a new key — or just the strings you want
   * to change — to localize or rebrand the widget.
   */
  messages?: DeepPartial<Messages>;
  /**
   * Show the feedback-type selector (Bug/Feature/General) inside the form.
   * Redundant when the type is already chosen via the floating trigger.
   * Default: true.
   */
  showType?: boolean;
  /**
   * Show the affected page URL inside the form. The URL is always transmitted
   * regardless (in `context.url` and appended to the description). Default: true.
   */
  showUrl?: boolean;
  /**
   * Record console warnings/errors, uncaught errors, failed requests and
   * navigations (last 50, URLs without query string) and attach them to the
   * feedback. The submitter sees them and can untick them. Default: true.
   */
  diagnostics?: boolean;
  /**
   * Keep feedback that cannot be delivered (offline, network error, 5xx/429
   * after retries) in IndexedDB and send it when the browser is back online
   * or the widget loads again. `onSuccess` fires on that later delivery. Set
   * `false` to show an error instead (e.g. on shared computers). Default: true.
   */
  offlineQueue?: boolean;
  /**
   * Render the widget in a shadow root so the page's CSS cannot restyle it.
   * Set `false` to render into the page DOM (e.g. to style it yourself, or
   * for tests that query `document`). Default: true.
   */
  shadowDom?: boolean;
  /**
   * Last chance to change or drop the payload before it is sent (e.g. to
   * strip data). Return `null` to drop it; the submitter still sees the
   * thank-you view. Errors thrown here are shown like delivery errors.
   */
  beforeSend?: (payload: WebhookPayload) => WebhookPayload | null | Promise<WebhookPayload | null>;
  onSuccess?: (result: WebhookResponse) => void;
  onError?: (error: Error) => void;
  secret?: string;
  /**
   * Custom trigger element.
   * - Pass a render function to replace the default floating button.
   * - Pass `null` to hide the button entirely (control via `useFeedbackContext`).
   * - Omit to use the default floating button.
   */
  trigger?: ((props: TriggerRenderProps) => ReactNode) | null;
}

export interface ResolvedConfig {
  webhookUrl: string;
  projectId: string;
  user: UserInfo | null;
  custom: Record<string, unknown>;
  types: Required<FeedbackTypeOption>[];
  retry: Partial<RetryConfig> | undefined;
  selectionMode: SelectionMode;
  screenshot: boolean;
  fields: FeedbackField[];
  position: Position;
  theme: Theme;
  /** Dark mode in effect (theme, or the system setting for `auto`). */
  dark: boolean;
  /** Palette for the current mode, defaults merged with overrides. */
  colors: FeedbackColors;
  /** Resolved message dictionary (built-in pack merged with overrides). */
  messages: Messages;
  showType: boolean;
  showUrl: boolean;
  onSuccess?: ((result: WebhookResponse) => void) | undefined;
  onError?: ((error: Error) => void) | undefined;
  secret?: string | undefined;
  beforeSend?: FeedbackProviderConfig['beforeSend'];
  offlineQueue: boolean;
}

export interface FeedbackContextValue {
  config: ResolvedConfig;
  zones: Map<string, ZoneRegistration>;
  registerZone: (zone: ZoneRegistration) => void;
  unregisterZone: (id: string) => void;
  /** Current phase of the widget state machine */
  phase: WidgetPhase;
  /** Enter selection mode (or form directly when selectionMode=none) */
  openWidget: () => void;
  /**
   * Confirm selection; captures a screenshot (if enabled) then opens the form.
   * Pass a clip rect to capture a free region instead of the zone's element.
   */
  confirmSelection: (zone?: ZoneInfo | null, clip?: ClipRect) => void;
  /** Go back to selection to add another screenshot, keeping the current draft */
  addAnotherScreenshot: () => void;
  /** Open the form directly without capturing a screenshot */
  skipSelection: () => void;
  /** Close and reset everything */
  closeWidget: () => void;
  /**
   * Leave selection without capturing: back to the form when a draft exists
   * (e.g. after "add image"), otherwise close.
   */
  cancelSelection: () => void;
  /** The draft holds input or images that closing would discard. */
  draftDirty: boolean;
  selectedZone: ZoneInfo | null;
  setSelectedZone: (zone: ZoneInfo | null) => void;
  /**
   * URL of the page the feedback is about, captured when the widget opened.
   * Survives SPA navigation between opening and submitting.
   */
  pageUrl: string;
  /** Capture via the Screen Capture API (exact, one permission prompt) instead of the DOM render. */
  pixelPerfect: boolean;
  setPixelPerfect: (on: boolean) => void;

  // ── Draft (lifted here so it survives the modal unmounting during capture
  //    and SPA page navigation between captures) ──
  draftType: FeedbackType;
  setDraftType: (t: FeedbackType) => void;
  draftTitle: string;
  setDraftTitle: (s: string) => void;
  draftDescription: string;
  setDraftDescription: (s: string) => void;
  /** Values for the configurable form fields (keyed by field name). */
  fieldValues: Record<string, string>;
  setFieldValue: (name: string, value: string) => void;
  /** Collected screenshots (base64 PNG data URLs). */
  screenshots: string[];
  /** Replace the screenshot at an index (used after annotation). */
  updateScreenshotAt: (index: number, dataUrl: string) => void;
  /** Remove a collected screenshot. */
  removeScreenshotAt: (index: number) => void;
  /** Append an image (e.g. pasted from the clipboard) as a screenshot. */
  addScreenshot: (dataUrl: string) => void;
  /** Diagnostics recorded up to the moment the widget opened. */
  diagnostics: DiagnosticEntry[];
}

export interface BuildPayloadInput {
  type: FeedbackType;
  title: string;
  description: string;
  zone?: ZoneInfo | null;
  screenshot?: string | null;
  screenshots?: string[];
  projectId: string;
  user: UserInfo | null;
  custom: Record<string, unknown>;
  diagnostics?: DiagnosticEntry[];
  /**
   * URL of the page the feedback is about. Captured when the widget opens so it
   * survives SPA navigation between opening and submitting. Falls back to
   * `window.location.href` at submit time when omitted.
   */
  url?: string;
}
