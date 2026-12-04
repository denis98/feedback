# @denis98/feedback-widget

[![npm version](https://img.shields.io/npm/v/@denis98/feedback-widget.svg)](https://www.npmjs.com/package/@denis98/feedback-widget)
[![CI](https://github.com/denis98/feedback-widget/actions/workflows/ci.yml/badge.svg)](https://github.com/denis98/feedback-widget/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Lightweight, open-source feedback widget for React. Users report bugs, request
features, or leave general feedback — optionally with **screenshots** (full
page, a clicked element, or a freely drawn region) that they **draw on** right
in the dialog. Submissions are delivered to any webhook (e.g. a ticket system).
Types, fields, texts and colours are configurable.

## Features

- 🎯 **Flexible selection** — click a single element, **drag a region** over
  several components, pick a registered zone, or capture the full screen.
- 🖼 **Screenshots without permission prompts** — rendered from the DOM in
  every browser; an optional **Pixelgenau** toggle uses the Screen Capture API
  for an exact image (one prompt per feedback, not per image).
- ✏️ **Draw on the image** — the dialog shows the screenshot large, with pen,
  rectangle, colours, undo and clear; inputs sit to the right.
- 🕶 **Redaction** — a _Schwärzen_ tool blacks out areas for good, and
  elements marked `data-feedback-mask` (plus password inputs) are blacked out
  automatically in every screenshot.
- 🩺 **Diagnostics** — console warnings/errors, uncaught errors, failed
  requests and navigations before the feedback are attached; the submitter sees
  them and can untick them. `beforeSend` filters the payload.
- 📴 **Offline queue** — feedback that cannot be delivered is kept in
  IndexedDB and sent once the connection is back.
- ⌨️ **Keyboard and screen readers** — Escape, focus trap, focus moves into the
  widget and back to where it came from.
- 🧱 **Isolated** — rendered in a shadow root, so the page's CSS can't break it;
  usable without React via `mountFeedbackWidget` or a `<script>` tag.
- 🗂 **Multiple screenshots** per submission; add more via “Weiteres Bild”,
  even after navigating to another page, or add images from other tools:
  dropzone, paste (Ctrl+V / ⌘V) or file picker.
- 🏷 **Your own feedback types** — pick, order and relabel the built-in ones or
  add your own (`types`).
- 🎨 **Your colours** — brand colour and palette for light and dark mode.
- 📝 **Flexible form schema** — declare your own `fields`; values map to the
  submitter (`user`) or arbitrary `custom` data.
- ✉️ **Contact + thank-you** — optional name/email so you can follow up.
- 🔌 **Webhook delivery** with retry and optional HMAC signing. Zero UI dependencies (inline styles).

## Install

```bash
npm install @denis98/feedback-widget
```

Peer dependencies: `react` and `react-dom` (>= 18).

## Usage

```tsx
import { FeedbackProvider } from '@denis98/feedback-widget';

export function App() {
  return (
    <FeedbackProvider
      webhookUrl="/api/feedback"
      selectionMode="pixel" // click an element OR drag a region
      screenshot
      collectContact // optional name + email fields
      user={{ id: '42', email: 'a@b.c', name: 'Ada' }}
    >
      <YourApp />
    </FeedbackProvider>
  );
}
```

The provider renders a floating trigger button and the feedback modal. Pass a
custom `trigger` render-prop to replace the button, or `trigger={null}` to drive
the widget yourself via `useFeedbackContext()`.

### Without React

Apps without React (Vue, Angular, server-rendered pages) mount the widget with
one call; zones come from `data-feedback-zone` attributes:

```js
import { mountFeedbackWidget } from '@denis98/feedback-widget'; // needs react + react-dom installed

const widget = mountFeedbackWidget({ webhookUrl: '/api/feedback', screenshot: true });
document.querySelector('#help').addEventListener('click', () => widget.open());
widget.update({ user: { id: '42', email: 'a@b.c' } }); // e.g. after login
widget.destroy();
```

Or with a `<script>` tag, React included (~75 KB gzipped):

```html
<script src="https://unpkg.com/@denis98/feedback-widget/dist/feedback-widget.global.js"></script>
<script>
  FeedbackWidget.mount({ webhookUrl: '/api/feedback', screenshot: true, locale: 'de' });
</script>
```

The instance has `open()`, `close()`, `update(options)` and `destroy()`.

### Flow

1. **Trigger** — hovering the floating button shows one button per feedback
   type; clicking one starts the report with that type preselected.
2. **Selection** — the user drags a region or clicks an element (see
   [Selection modes](#selection-modes)). The bar at the bottom also offers
   _Ganzer Bildschirm_, _Ohne Screenshot_ and the _Pixelgenau_ checkbox.
3. **Dialog** — with `screenshot` on, the dialog is wide: the current image on
   the left, drawable, with the thumbnails and a “+” tile below; the inputs on
   the right. Without an image the left side is a dropzone. On narrow screens
   the inputs move below the image. With `screenshot` off it is a compact form.
4. **Submit** — the payload goes to `webhookUrl`; a returned ticket id/link is
   shown in the thank-you view.

## Props

| Prop               | Default                         | Purpose                                                          |
| ------------------ | ------------------------------- | ---------------------------------------------------------------- |
| `webhookUrl`       | —                               | Where the payload is `POST`ed (required).                        |
| `projectId`        | `'default'`                     | Sent as `payload.projectId`.                                     |
| `user`             | `null`                          | Known submitter, sent as `payload.user`.                         |
| `custom`           | `{}`                            | Extra data merged into `payload.custom`.                         |
| `types`            | `['bug', 'feature', 'general']` | Offered feedback types — see [Feedback types](#feedback-types).  |
| `selectionMode`    | `'hybrid'`                      | See [Selection modes](#selection-modes).                         |
| `autoDiscovery`    | `true`                          | Treat elements with `data-feedback-zone` as zones.               |
| `screenshot`       | `false`                         | Enable screenshots, the image pane and image upload.             |
| `screenshotCursor` | `false`                         | Include the mouse cursor (Pixelgenau only).                      |
| `mask`             | `[]`                            | Extra selectors to black out — see [Privacy](#privacy).          |
| `collectContact`   | `false`                         | Add optional name + e-mail inputs.                               |
| `fields`           | `[]`                            | Your own inputs — see [Form fields](#form-fields).               |
| `showType`         | `true`                          | Show the type selector in the form.                              |
| `showUrl`          | `true`                          | Show the page URL in the form (always transmitted).              |
| `position`         | `'bottom-right'`                | Corner of the floating trigger.                                  |
| `theme`            | `'auto'`                        | `'light'`, `'dark'` or follow the system.                        |
| `colors`           | —                               | Light-mode colours — see [Colours](#colours-and-theme).          |
| `darkColors`       | —                               | Dark-mode colours.                                               |
| `locale`           | `'en'`                          | Built-in texts: `'en'` or `'de'`.                                |
| `messages`         | —                               | Override any text — see [Localization](#localization).           |
| `retry`            | 3 retries, exponential backoff  | `{ maxRetries, baseDelay, maxDelay, backoffFactor }`.            |
| `secret`           | —                               | Sign the body (`X-Feedback-Signature`, HMAC-SHA256).             |
| `diagnostics`      | `true`                          | Attach recent errors/requests — see [Diagnostics](#diagnostics). |
| `beforeSend`       | —                               | Change or drop the payload before it is sent.                    |
| `offlineQueue`     | `true`                          | Queue undeliverable feedback — see [Offline](#offline-queue).    |
| `shadowDom`        | `true`                          | Render in a shadow root, isolated from the page's CSS.           |
| `onSuccess`        | —                               | Called with the webhook response.                                |
| `onError`          | —                               | Called when delivery finally fails.                              |
| `trigger`          | floating button                 | Render-prop for your own button, or `null` for none.             |

## Selection modes

| Mode     | Behaviour                                                              |
| -------- | ---------------------------------------------------------------------- |
| `zone`   | Only `<FeedbackZone>` regions are selectable.                          |
| `pixel`  | Click an element or drag a free region.                                |
| `hybrid` | Zones take priority; element/region selection applies everywhere else. |
| `region` | Drag-to-select region only.                                            |
| `none`   | Skip selection and open the form directly.                             |

When `screenshot` is enabled the selection bar also offers **Ganzer
Bildschirm** and **Ohne Screenshot** (text-only).

## Feedback types

`types` sets which types are offered and in which order; the first is
preselected. Use the built-in ids (`bug`, `feature`, `general`, labelled by the
locale) and/or your own:

```tsx
<FeedbackProvider
  webhookUrl="/api/feedback"
  types={[
    'bug',
    { id: 'question', label: 'Frage zur Abrechnung', shortLabel: 'Frage' },
    { id: 'data', label: 'Falsche Daten', icon: '⚠' },
  ]}
/>
```

`label` is shown in the form, `shortLabel` on the floating trigger (defaults to
`label`), `icon` before both (default: none). The `id` is sent as
`payload.type`. Pass an object with a built-in id to relabel it.

## Screenshots

Capture strategy:

1. **Default: `modern-screenshot`** (`domToPng`) re-renders the visible page
   and crops it to the selection. No permission prompt, same in every browser.
   Canvas/WebGL, cross-origin iframes or some fonts can come out differently.
2. **Pixelgenau** (checkbox in the selection bar, Chrome/Edge only): the Screen
   Capture API (`getDisplayMedia` + `preferCurrentTab`) grabs a real frame of
   the tab. The browser asks once; the share stays open for further images and
   ends when the feedback is sent or closed. Falls back to 1. when denied.

Off-screen elements are scrolled into view first.

Images from other sources can be added while the form is open: drop them on
the dialog (without an image the left side is a dropzone you can also click),
paste them (Ctrl+V / ⌘V), or pick files via “Bild hochladen” / the “+” tile.
The user draws on the image shown large; each stroke is merged into the PNG
right away, and the thumbnails switch between images.
Any browser-readable format is converted to PNG and downscaled to at most
2560 px on the longest edge (`MAX_IMAGE_EDGE`) to keep the payload small.
Pasting into a text field that also receives text (e.g. cells copied from
Excel) inserts the text only.

Screenshots are delivered as base64 PNG data URLs (`screenshots: string[]`, plus
`screenshot` = the first, for backward compatibility).

## Privacy

Screenshots show the page as the user sees it, including customer data. Three
ways to keep it out:

- **`data-feedback-mask`** on any element: it is blacked out in every
  screenshot — the element's box and anything overflowing it. Password inputs
  are always masked.
- **`mask`** prop: extra CSS selectors, e.g. `mask={['.iban', '[data-pii]']}`.
- **Schwärzen** tool in the image editor: the user blacks out areas by hand.

Masks are painted onto the image before it reaches the dialog, so the hidden
pixels never leave the browser. Undo in the editor only removes the user's own
marks.

## Diagnostics

While the provider is mounted it records the last 50 console warnings/errors,
uncaught errors and unhandled rejections, failed requests (`fetch` and XHR with
status ≥ 400 or a network error, failed `<img>`/`<script>` loads) and SPA
navigations. URLs are stored without query string and hash; messages are cut
at 500 characters. When the widget opens, the entries so far are attached as
`payload.diagnostics`; the form shows _Technische Details anhängen (n)_ with
the list, and the submitter can untick it.

Turn it off with `diagnostics={false}`, or filter with `beforeSend`:

```tsx
<FeedbackProvider
  webhookUrl="/api/feedback"
  beforeSend={(payload) => ({
    ...payload,
    diagnostics: payload.diagnostics.filter((d) => d.category !== 'console'),
  })}
/>
```

`beforeSend` may return a new payload, the same one, or `null` to drop it (the
submitter still sees the thank-you view). It may be async.
`getDiagnostics()` returns the current entries, e.g. for your own error dialog.

## Offline queue

When delivery fails for a reason that may pass (offline, network error, 5xx or
429 after the retries), the payload is stored in IndexedDB and the dialog says
it will be sent later. The queue is flushed when the browser comes back online,
when the tab becomes visible again and whenever the widget mounts; `onSuccess`
fires then. A 4xx rejection is not queued: the error shows and the draft stays.
Entries expire after 7 days, at most 20 are kept, and two open tabs never send
the same entry at once. A delivery whose response got lost is sent again, so
de-duplicate by `feedbackId` on the receiving side. Turn it off with
`offlineQueue={false}` (e.g. on shared computers).

## Keyboard

Tab reaches the floating button and moves straight into the type buttons; Enter
starts. During selection, focus sits on _Ganzer Bildschirm_ and Escape cancels
(back to the form if a draft exists). In the dialog the title field has focus,
Tab stays inside, and Escape closes — after asking, when text or images would
be lost. On close, focus returns to where it was.

## Styling isolation

The widget renders into a shadow root on a host element at the end of
`<body>` (`[data-feedback-host]`), so global rules like `button { … }` or
resets do not reach it. Its styles are applied through a constructable
stylesheet, which a strict CSP allows. Pass `shadowDom={false}` to render into
the page instead, e.g. to style it from outside or in tests that query
`document` directly.

## Form fields

The right-hand side of the dialog is built from these parts:

| Part                  | Controlled by                                                                              | Default |
| --------------------- | ------------------------------------------------------------------------------------------ | ------- |
| Feedback type buttons | `showType`                                                                                 | shown   |
| Page URL              | `showUrl`                                                                                  | shown   |
| Title (required)      | always shown                                                                               | —       |
| Description           | always shown                                                                               | —       |
| Name + e-mail         | `collectContact`                                                                           | hidden  |
| Your own inputs       | `fields` (text, e-mail, textarea, select; required or optional; hidden with a fixed value) | none    |

A form without contact fields simply leaves out `collectContact`.

```tsx
<FeedbackProvider
  webhookUrl="/api/feedback"
  fields={[
    { name: 'name', label: 'Name', type: 'text', mapTo: 'name' },
    { name: 'email', label: 'E-Mail', type: 'email', mapTo: 'email' },
    {
      name: 'severity',
      label: 'Severity',
      type: 'select',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'high', label: 'High' },
      ],
    },
  ]}
>
  {/* … */}
</FeedbackProvider>
```

`mapTo` fields go into `payload.user`; everything else into `payload.custom`.

To send known data (e.g. the logged-in user's contact) **without showing an
input**, mark a field `hidden` and give it a `defaultValue` — it's submitted
silently and skips validation:

```tsx
fields={[
  { name: 'email', label: 'E-Mail', type: 'email', mapTo: 'email', hidden: true, defaultValue: user.email },
  { name: 'plan', label: 'Plan', hidden: true, defaultValue: user.plan },
]}
```

(For just the user's identity, the `user` prop already lands in `payload.user`
with no fields at all.)

## Localization

Two message packs ship built in: `en` (default) and `de`. Pick one with `locale`:

```tsx
<FeedbackProvider webhookUrl="/api/feedback" locale="de">
  {/* … */}
</FeedbackProvider>
```

Override individual strings — or add a whole new language — with `messages`
(deep-merged onto the chosen `locale` pack, so you only specify what changes):

```tsx
<FeedbackProvider
  webhookUrl="/api/feedback"
  locale="de"
  messages={{
    form: { submit: 'Abschicken', heading: 'Feedback' },
    success: { heading: 'Vielen Dank!' },
  }}
>
  {/* … */}
</FeedbackProvider>
```

Interpolated strings use `{token}` placeholders (e.g. `selection.region:
"Area {width}×{height}"`). The full `Messages` type, the built-in packs
(`builtinMessages`) and the `resolveMessages` / `format` helpers are exported
for building a complete custom language:

```ts
import { builtinMessages, type Messages, type DeepPartial } from '@denis98/feedback-widget';

const fr: DeepPartial<Messages> = { trigger: { open: 'Retour' }, form: { submit: 'Envoyer' } };
```

Two display-only flags let you hide elements that are redundant in your setup
(the data is still transmitted): `showType={false}` (type chosen via the hover
trigger) and `showUrl={false}` (page URL stays in `context.url` and the
description).

## Colours and theme

`theme` picks light, dark or `auto` (follows the system). `colors` overrides the
light palette, `darkColors` the dark one. Your brand colours (`primary`,
`onPrimary`) from `colors` carry over to dark mode unless `darkColors` sets
them, so a brand colour usually needs one line:

```tsx
<FeedbackProvider webhookUrl="/api/feedback" colors={{ primary: '#0f766e' }} />
```

| Key               | Used for                                                    | Light     | Dark      |
| ----------------- | ----------------------------------------------------------- | --------- | --------- |
| `primary`         | Trigger, primary buttons, selected type and image, dropzone | `#2563eb` | `#2563eb` |
| `onPrimary`       | Text on `primary`                                           | `#ffffff` | `#ffffff` |
| `background`      | Dialog and type picker                                      | `#ffffff` | `#1f2937` |
| `text`            | Text                                                        | `#111827` | `#f9fafb` |
| `mutedText`       | Hints, placeholders                                         | `#6b7280` | `#9ca3af` |
| `border`          | Borders and dividers                                        | `#e5e7eb` | `#374151` |
| `inputBackground` | Inputs and secondary buttons                                | `#f9fafb` | `#374151` |

Any CSS colour works. Selected states are a light tint of `primary`
(`color-mix`). The drawing colours, the selection bar and the image editor's
dark toolbar stay fixed so they read well on any screenshot.

## Webhook payload

```ts
interface WebhookPayload {
  projectId: string;
  feedbackId: string; // UUID
  type: string; // 'bug' | 'feature' | 'general' or your own type id
  title: string;
  description: string;
  zone: ZoneInfo | null;
  context: { url; userAgent; viewport; timestamp; locale }; // url = affected page, captured when the widget opened
  user: { id?; email?; name? } | null;
  screenshot: string | null; // data:image/png;base64,…  (= screenshots[0])
  screenshots: string[];
  custom: Record<string, unknown>;
  diagnostics: { timestamp; category; level; message }[]; // see Diagnostics
}
```

The submitter's name/email (from the `user` prop or `mapTo` fields) and the
affected page URL are also appended to `description` as plain lines (`Name: …`,
`Email: …`, `Page: …`), so they show up in ticket text even if your sink only
renders the description. They remain available structured in `user` /
`context.url` too.

Return a `WebhookResponse` (`{ ticketId?, ticketUrl?, message? }`) to show a
confirmation linking to the created ticket. Set `secret` to sign the body
(`X-Feedback-Signature`, HMAC-SHA256). `formatters` (`toMarkdown`,
`toPlainText`, `toHTML`) help render the payload server-side.

## Development

```bash
npm run dev            # tsup watch build
npm test               # vitest
npm run typecheck      # tsc --noEmit
npm run build          # bundle to dist/ (deps externalized)
npm run build:vendored # self-contained bundle (modern-screenshot inlined)
npm run storybook      # interactive playground
```

## License

[MIT](./LICENSE) © Denis Graipel
