import React, { useCallback, useEffect, useRef, useState, FormEvent } from 'react';
import { useFeedbackContext } from '../context/FeedbackContext.js';
import { buildPayload } from '../utils/payload-builder.js';
import { submitWithRetry } from '../utils/retry.js';
import { ScreenshotAnnotator } from './ScreenshotAnnotator.js';
import { blobToPngDataUrl } from '../utils/screenshot.js';
import { format } from '../i18n.js';
import type { Messages } from '../i18n.js';
import type { FeedbackColors, WebhookResponse } from '../types.js';
import { tint } from '../theme.js';

type SubmitState =
  | { status: 'idle' }
  | { status: 'submitting' }
  | { status: 'success'; result: WebhookResponse }
  | { status: 'error'; error: Error };

export function FeedbackModal() {
  const {
    config,
    closeWidget,
    selectedZone,
    pageUrl,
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
    addAnotherScreenshot,
    addScreenshot,
  } = useFeedbackContext();

  const m = config.messages;
  const visibleFields = config.fields.filter((f) => !f.hidden);
  const [submitState, setSubmitState] = useState<SubmitState>({ status: 'idle' });
  // Image shown large (and drawn on) in the left pane; a new image takes over.
  const [active, setActive] = useState(Math.max(0, screenshots.length - 1));
  const shotCount = useRef(screenshots.length);
  useEffect(() => {
    if (screenshots.length > shotCount.current) setActive(screenshots.length - 1);
    else setActive((i) => Math.min(i, Math.max(0, screenshots.length - 1)));
    shotCount.current = screenshots.length;
  }, [screenshots.length]);
  const activeSrc = screenshots[active];
  const onAnnotate = useCallback(
    (dataUrl: string) => updateScreenshotAt(active, dataUrl),
    [active, updateScreenshotAt],
  );

  // Images from other sources: paste, drag & drop, or file picker.
  const acceptsImages = config.screenshot && submitState.status !== 'success';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [imageRejected, setImageRejected] = useState(false);

  const addImageFiles = useCallback(
    (files: File[]) => {
      const images = files.filter((f) => f.type.startsWith('image/'));
      void Promise.allSettled(images.map((f) => blobToPngDataUrl(f))).then((results) => {
        let failed = files.length - images.length;
        results.forEach((r) => {
          if (r.status === 'fulfilled') addScreenshot(r.value);
          else {
            failed++;
            console.warn('[feedback-widget] Image could not be read:', r.reason);
          }
        });
        setImageRejected(failed > 0);
      });
    },
    [addScreenshot],
  );

  useEffect(() => {
    if (!acceptsImages) return;
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData;
      if (!data) return;
      const images = Array.from(data.items)
        .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
        .map((i) => i.getAsFile())
        .filter((f): f is File => f !== null);
      if (images.length === 0) return;
      // Office apps put a picture of copied text on the clipboard too:
      // in a text field the text wins.
      const t = e.target;
      const inTextField = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
      if (inTextField && data.getData('text/plain')) return;
      e.preventDefault();
      addImageFiles(images);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [acceptsImages, addImageFiles]);

  const dragProps = acceptsImages
    ? {
        onDragOver: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault(); // allows the drop
          e.dataTransfer.dropEffect = 'copy';
          setDragActive(true);
        },
        onDragLeave: (e: React.DragEvent) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragActive(false);
        },
        onDrop: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDragActive(false);
          addImageFiles(Array.from(e.dataTransfer.files));
        },
      }
    : {};

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!draftTitle.trim()) return;

    // Collect the flexible field values, splitting user-mapped vs custom data.
    const userFromFields: Record<string, string> = {};
    const customFromFields: Record<string, unknown> = {};
    for (const f of config.fields) {
      const value = (fieldValues[f.name] ?? '').trim();
      // Hidden fields carry prefilled values straight into the payload; the user
      // can't edit them, so they skip validation.
      if (!f.hidden) {
        if (f.required && !value) {
          setSubmitState({
            status: 'error',
            error: new Error(format(m.form.requiredField, { field: f.label })),
          });
          return;
        }
        if (f.type === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          setSubmitState({
            status: 'error',
            error: new Error(format(m.form.invalidEmail, { field: f.label })),
          });
          return;
        }
      }
      if (!value) continue;
      if (f.mapTo) userFromFields[f.mapTo] = value;
      else customFromFields[f.name] = value;
    }

    // Merge configured user with mapped field values (entered wins).
    const mergedUser =
      config.user || Object.keys(userFromFields).length > 0
        ? { ...(config.user ?? {}), ...userFromFields }
        : null;

    const mergedCustom = { ...config.custom, ...customFromFields };

    setSubmitState({ status: 'submitting' });

    // Append context (submitter contact + affected page URL) to the description
    // so it shows up in the ticket text — not just in payload.user / context.url.
    const description = draftDescription.trim();
    const metaLines = [
      mergedUser?.name && `${m.form.nameLabel}: ${mergedUser.name}`,
      mergedUser?.email && `${m.form.emailLabel}: ${mergedUser.email}`,
      pageUrl && `${m.form.pageLabel}: ${pageUrl}`,
    ].filter(Boolean);
    const fullDescription = [description, metaLines.join('\n')].filter(Boolean).join('\n\n');

    const payload = buildPayload({
      type: draftType,
      title: draftTitle.trim(),
      description: fullDescription,
      zone: selectedZone,
      screenshots,
      ...(pageUrl && { url: pageUrl }),
      projectId: config.projectId,
      user: mergedUser,
      custom: mergedCustom,
    });

    try {
      const result = await submitWithRetry(
        payload,
        config.webhookUrl,
        config.retry,
        undefined,
        config.secret,
      );
      setSubmitState({ status: 'success', result });
      config.onSuccess?.(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      setSubmitState({ status: 'error', error });
      config.onError?.(error);
    }
  }

  function handleClose() {
    closeWidget();
    setSubmitState({ status: 'idle' });
  }

  const styles = getStyles(config.colors, config.dark);

  return (
    <div
      style={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label="Feedback"
      data-feedback-widget
      data-feedback-modal
      {...dragProps}
    >
      <div
        style={{
          ...styles.modal,
          ...(config.screenshot && submitState.status !== 'success' ? styles.modalWide : {}),
          ...(dragActive ? styles.modalDragActive : {}),
        }}
      >
        {/* Header */}
        <div style={styles.header}>
          <h2 style={styles.heading}>{m.form.heading}</h2>
          <button
            onClick={handleClose}
            style={styles.closeBtn}
            aria-label={m.form.close}
            type="button"
          >
            ✕
          </button>
        </div>

        {submitState.status === 'success' ? (
          <SuccessView
            result={submitState.result}
            onClose={handleClose}
            styles={styles}
            messages={m}
          />
        ) : (
          <div style={styles.body}>
            {config.screenshot && (
              <section style={styles.imagePane} aria-label={m.form.screenshots}>
                {dragActive ? (
                  <div style={{ ...styles.stage, ...styles.dropZone }}>{m.form.dropHere}</div>
                ) : activeSrc ? (
                  <ScreenshotAnnotator
                    key={`${active}-${screenshots.length}`}
                    src={activeSrc}
                    primary={config.colors.primary}
                    messages={m}
                    onChange={onAnnotate}
                  />
                ) : (
                  // Dropzone: drop anywhere on the dialog, or click the area (the
                  // buttons keep it reachable by keyboard).
                  <div
                    style={{ ...styles.stage, cursor: 'pointer' }}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) fileInputRef.current?.click();
                    }}
                  >
                    <p style={{ margin: 0, pointerEvents: 'none' }}>{m.form.noScreenshot}</p>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        style={styles.primarySmallBtn}
                      >
                        {m.form.uploadImage}
                      </button>
                      <button
                        type="button"
                        onClick={addAnotherScreenshot}
                        style={styles.secondaryBtn}
                      >
                        {m.form.addScreenshot}
                      </button>
                    </div>
                  </div>
                )}
                {screenshots.length > 0 && (
                  <div style={styles.galleryLabel}>
                    {m.form.screenshots} ({screenshots.length}) – {m.form.screenshotsHint}
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  data-testid="feedback-image-input"
                  onChange={(e) => {
                    addImageFiles(Array.from(e.target.files ?? []));
                    e.target.value = ''; // same file can be picked again
                  }}
                />
                {screenshots.length > 0 && (
                  <div style={styles.galleryGrid}>
                    {screenshots.map((shot, i) => (
                      <div
                        key={i}
                        style={{ ...styles.thumbWrap, ...(i === active ? styles.thumbActive : {}) }}
                      >
                        <img
                          src={shot}
                          alt={`Screenshot ${i + 1}`}
                          style={styles.thumb}
                          onClick={() => setActive(i)}
                          title={m.form.enlargeTitle}
                        />
                        <button
                          type="button"
                          onClick={() => removeScreenshotAt(i)}
                          style={styles.thumbRemove}
                          aria-label={format(m.form.removeScreenshot, { index: i + 1 })}
                          title={m.form.remove}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      style={{ ...styles.thumbWrap, ...styles.addTile }}
                      aria-label={m.form.uploadImage}
                      title={m.form.uploadImage}
                    >
                      +
                    </button>
                  </div>
                )}
                <div
                  style={imageRejected ? styles.imageRejected : styles.imageHint}
                  role={imageRejected ? 'alert' : undefined}
                >
                  {imageRejected ? m.form.imageRejected : m.form.imageHint}
                </div>
              </section>
            )}
            <form
              style={config.screenshot ? styles.formPane : undefined}
              onSubmit={(e) => {
                void handleSubmit(e);
              }}
              noValidate
            >
              {/* Type selection */}
              {config.showType && (
                <div style={styles.typeRow}>
                  {config.types.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDraftType(t.id)}
                      aria-pressed={draftType === t.id}
                      style={{
                        ...styles.typeBtn,
                        ...(draftType === t.id ? styles.typeBtnActive : {}),
                      }}
                    >
                      {t.icon && `${t.icon} `}
                      {t.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Affected page URL */}
              {config.showUrl && pageUrl && (
                <div style={styles.urlBadge} title={pageUrl}>
                  <span style={styles.urlText}>{pageUrl}</span>
                </div>
              )}

              {/* Zone indicator (only when screenshots are disabled) */}
              {!config.screenshot && selectedZone && (
                <div style={styles.zoneBadge}>
                  <span>{selectedZone.label}</span>
                </div>
              )}

              {/* Title */}
              <div style={styles.field}>
                <label style={styles.label} htmlFor="fw-title">
                  {m.form.title} *
                </label>
                <input
                  id="fw-title"
                  style={styles.input}
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder={m.form.titlePlaceholder}
                  required
                  maxLength={200}
                />
              </div>

              {/* Description */}
              <div style={styles.field}>
                <label style={styles.label} htmlFor="fw-description">
                  {m.form.description}
                </label>
                <textarea
                  id="fw-description"
                  style={{ ...styles.input, ...styles.textarea }}
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value)}
                  placeholder={m.form.descriptionPlaceholder}
                  rows={4}
                />
              </div>

              {/* Flexible, app-defined fields (incl. optional contact via collectContact).
                Hidden fields are submitted with their prefilled value but not rendered. */}
              {visibleFields.length > 0 && (
                <div style={styles.contactRow}>
                  {visibleFields.map((f) => (
                    <div key={f.name} style={{ ...styles.field, flex: 1, minWidth: '160px' }}>
                      <label style={styles.label} htmlFor={`fw-field-${f.name}`}>
                        {f.label}{' '}
                        {!f.required && <span style={styles.optional}>{m.form.optional}</span>}
                      </label>
                      {f.type === 'textarea' ? (
                        <textarea
                          id={`fw-field-${f.name}`}
                          style={{ ...styles.input, ...styles.textarea }}
                          value={fieldValues[f.name] ?? ''}
                          onChange={(e) => setFieldValue(f.name, e.target.value)}
                          placeholder={f.placeholder ?? ''}
                          rows={3}
                        />
                      ) : f.type === 'select' ? (
                        <select
                          id={`fw-field-${f.name}`}
                          style={styles.input}
                          value={fieldValues[f.name] ?? ''}
                          onChange={(e) => setFieldValue(f.name, e.target.value)}
                        >
                          <option value="">–</option>
                          {(f.options ?? []).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id={`fw-field-${f.name}`}
                          style={styles.input}
                          type={f.type === 'email' ? 'email' : 'text'}
                          value={fieldValues[f.name] ?? ''}
                          onChange={(e) => setFieldValue(f.name, e.target.value)}
                          placeholder={f.placeholder ?? ''}
                          autoComplete={
                            f.mapTo === 'email' ? 'email' : f.mapTo === 'name' ? 'name' : 'off'
                          }
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Error */}
              {submitState.status === 'error' && (
                <p style={styles.errorText} role="alert">
                  {format(m.form.submitError, { message: submitState.error.message })}
                </p>
              )}

              {/* Actions */}
              <div style={styles.actions}>
                {config.screenshot && (
                  <button
                    type="button"
                    onClick={addAnotherScreenshot}
                    style={styles.secondaryBtn}
                    disabled={submitState.status === 'submitting'}
                  >
                    {m.form.addScreenshot}
                  </button>
                )}
                <button
                  type="submit"
                  style={{
                    ...styles.submitBtn,
                    ...(submitState.status === 'submitting' ? styles.submitBtnDisabled : {}),
                  }}
                  disabled={submitState.status === 'submitting' || !draftTitle.trim()}
                >
                  {submitState.status === 'submitting' ? m.form.submitting : m.form.submit}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

function SuccessView({
  result,
  onClose,
  styles,
  messages,
}: {
  result: WebhookResponse;
  onClose: () => void;
  styles: ReturnType<typeof getStyles>;
  messages: Messages;
}) {
  return (
    <div style={styles.successView}>
      <div style={styles.successIcon}>✓</div>
      <h3 style={styles.successHeading}>{messages.success.heading}</h3>
      <p style={styles.successText}>{result.message ?? messages.success.message}</p>
      {result.ticketId && (
        <p style={styles.ticketInfo}>
          {result.ticketUrl ? (
            <a
              href={result.ticketUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={styles.ticketLink}
            >
              #{result.ticketId}
            </a>
          ) : (
            <span>#{result.ticketId}</span>
          )}
        </p>
      )}
      <button onClick={onClose} style={styles.submitBtn} type="button">
        {messages.success.close}
      </button>
    </div>
  );
}

function getStyles(c: FeedbackColors, isDark: boolean) {
  const bg = c.background;
  const text = c.text;
  const border = c.border;
  const inputBg = c.inputBackground;
  const mutedText = c.mutedText;
  const primary = c.primary;
  const selected = tint(primary, bg);

  return {
    overlay: {
      position: 'fixed' as const,
      inset: 0,
      backgroundColor: 'rgba(0,0,0,0.4)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999,
    },
    modal: {
      backgroundColor: bg,
      color: text,
      borderRadius: '12px',
      padding: '24px',
      width: '100%',
      maxWidth: '480px',
      maxHeight: '90vh',
      overflowY: 'auto' as const,
      boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
      fontFamily: 'system-ui, -apple-system, sans-serif',
    },
    // Image left, inputs right; wraps to one column on narrow screens.
    modalWide: {
      maxWidth: '1280px',
      width: '94vw',
      height: '90vh',
      display: 'flex',
      flexDirection: 'column' as const,
    },
    body: {
      flex: 1,
      minHeight: 0,
      display: 'flex',
      flexWrap: 'wrap' as const,
      gap: '24px',
    },
    imagePane: {
      flex: '999 1 480px',
      minHeight: 'min(420px, 60vh)',
      height: '100%',
      display: 'flex',
      flexDirection: 'column' as const,
      gap: '8px',
      minWidth: 0,
    },
    formPane: {
      flex: '1 1 320px',
      maxHeight: '100%',
      overflowY: 'auto' as const,
    },
    stage: {
      flex: 1,
      minHeight: 0,
      display: 'flex',
      flexDirection: 'column' as const,
      alignItems: 'center',
      justifyContent: 'center',
      gap: '12px',
      borderRadius: '8px',
      border: `2px dashed ${tint(mutedText, bg, 45)}`,
      backgroundColor: inputBg,
      color: mutedText,
      fontSize: '14px',
      textAlign: 'center' as const,
      padding: '24px',
    },
    thumbActive: {
      outline: `2px solid ${primary}`,
      outlineOffset: '1px',
    },
    header: {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: '20px',
    },
    heading: { margin: 0, fontSize: '18px', fontWeight: 600, color: text },
    closeBtn: {
      background: 'none',
      border: 'none',
      cursor: 'pointer',
      fontSize: '16px',
      color: mutedText,
      padding: '4px',
    },
    typeRow: {
      display: 'flex',
      gap: '8px',
      marginBottom: '16px',
      flexWrap: 'wrap' as const,
    },
    typeBtn: {
      padding: '6px 12px',
      borderRadius: '6px',
      border: `1px solid ${border}`,
      background: inputBg,
      color: text,
      cursor: 'pointer',
      fontSize: '13px',
      fontWeight: 500,
    },
    typeBtnActive: {
      borderColor: primary,
      backgroundColor: selected,
      color: text,
    },
    urlBadge: {
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      padding: '8px 12px',
      backgroundColor: inputBg,
      border: `1px solid ${border}`,
      borderRadius: '6px',
      marginBottom: '16px',
      fontSize: '12px',
      color: mutedText,
    },
    urlText: {
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap' as const,
    },
    galleryLabel: {
      fontSize: '12px',
      fontWeight: 500,
      color: mutedText,
    },
    modalDragActive: {
      outline: `3px dashed ${primary}`,
      outlineOffset: '-3px',
    },
    addTile: {
      border: `1px dashed ${mutedText}`,
      color: mutedText,
      fontSize: '24px',
      cursor: 'pointer',
    },
    primarySmallBtn: {
      padding: '10px 14px',
      borderRadius: '8px',
      border: 'none',
      backgroundColor: primary,
      color: c.onPrimary,
      fontWeight: 600,
      fontSize: '14px',
      cursor: 'pointer',
    },
    dropZone: {
      border: `2px dashed ${primary}`,
      color: text,
      backgroundColor: selected,
      fontWeight: 600,
    },
    imageHint: {
      fontSize: '12px',
      color: mutedText,
      marginTop: '6px',
    },
    imageRejected: {
      fontSize: '12px',
      color: isDark ? '#f87171' : '#dc2626',
      marginTop: '6px',
    },
    galleryGrid: {
      display: 'flex',
      flexWrap: 'wrap' as const,
      gap: '8px',
    },
    thumbWrap: {
      position: 'relative' as const,
      width: '92px',
      height: '64px',
      borderRadius: '8px',
      overflow: 'hidden',
      border: `1px solid ${border}`,
      backgroundColor: inputBg,
    },
    thumb: {
      width: '100%',
      height: '100%',
      objectFit: 'cover' as const,
      cursor: 'zoom-in',
      display: 'block',
    },
    thumbRemove: {
      position: 'absolute' as const,
      top: '3px',
      right: '3px',
      width: '20px',
      height: '20px',
      borderRadius: '50%',
      border: 'none',
      backgroundColor: 'rgba(0,0,0,0.6)',
      color: '#fff',
      cursor: 'pointer',
      fontSize: '11px',
      lineHeight: 1,
    },
    zoneBadge: {
      display: 'flex',
      alignItems: 'center',
      padding: '8px 12px',
      backgroundColor: selected,
      borderRadius: '6px',
      marginBottom: '16px',
      fontSize: '13px',
      color: text,
    },
    field: { marginBottom: '16px' },
    contactRow: {
      display: 'flex',
      gap: '10px',
      flexWrap: 'wrap' as const,
    },
    optional: { color: mutedText, fontWeight: 400 },
    label: {
      display: 'block',
      marginBottom: '6px',
      fontSize: '13px',
      fontWeight: 500,
      color: text,
    },
    input: {
      width: '100%',
      padding: '8px 12px',
      borderRadius: '6px',
      border: `1px solid ${border}`,
      backgroundColor: inputBg,
      color: text,
      fontSize: '14px',
      fontFamily: 'inherit', // textareas default to a monospace font
      boxSizing: 'border-box' as const,
      outline: 'none',
    },
    textarea: { resize: 'vertical' as const, minHeight: '80px' },
    errorText: {
      color: '#dc2626',
      fontSize: '13px',
      marginBottom: '12px',
    },
    actions: {
      display: 'flex',
      gap: '10px',
      alignItems: 'center',
    },
    secondaryBtn: {
      padding: '10px 14px',
      borderRadius: '8px',
      border: `1px solid ${border}`,
      backgroundColor: inputBg,
      color: text,
      fontWeight: 600,
      fontSize: '14px',
      cursor: 'pointer',
      whiteSpace: 'nowrap' as const,
    },
    submitBtn: {
      flex: 1,
      width: '100%',
      padding: '10px',
      borderRadius: '8px',
      border: 'none',
      backgroundColor: primary,
      color: c.onPrimary,
      fontWeight: 600,
      fontSize: '14px',
      cursor: 'pointer',
    },
    submitBtnDisabled: {
      opacity: 0.5,
      cursor: 'not-allowed',
    },
    successView: { textAlign: 'center' as const, padding: '16px 0' },
    successIcon: {
      width: '48px',
      height: '48px',
      backgroundColor: '#22c55e',
      color: '#fff',
      borderRadius: '50%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '24px',
      margin: '0 auto 16px',
    },
    successHeading: { margin: '0 0 8px', fontSize: '18px', color: text },
    successText: { color: mutedText, marginBottom: '12px', fontSize: '14px' },
    ticketInfo: { marginBottom: '20px', fontSize: '14px' },
    ticketLink: { color: primary, textDecoration: 'underline', fontWeight: 600 },
  };
}
