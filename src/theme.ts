import type { FeedbackColors, Theme } from './types.js';

const LIGHT: FeedbackColors = {
  primary: '#2563eb',
  onPrimary: '#ffffff',
  background: '#ffffff',
  text: '#111827',
  mutedText: '#6b7280',
  border: '#e5e7eb',
  inputBackground: '#f9fafb',
};

const DARK: FeedbackColors = {
  ...LIGHT,
  background: '#1f2937',
  text: '#f9fafb',
  mutedText: '#9ca3af',
  border: '#374151',
  inputBackground: '#374151',
};

export function isDarkTheme(theme: Theme): boolean {
  return (
    theme === 'dark' ||
    (theme === 'auto' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)
  );
}

/**
 * The palette for the current mode. `colors` applies to light mode; in dark
 * mode only its brand colours (primary/onPrimary) carry over, then `darkColors`.
 */
export function resolveColors(
  dark: boolean,
  colors: Partial<FeedbackColors> = {},
  darkColors: Partial<FeedbackColors> = {},
): FeedbackColors {
  if (!dark) return { ...LIGHT, ...colors };
  const brand = {
    ...(colors.primary && { primary: colors.primary }),
    ...(colors.onPrimary && { onPrimary: colors.onPrimary }),
  };
  return { ...DARK, ...brand, ...darkColors };
}

/** A light tint of `color` over `base`, e.g. for the selected type button. */
export const tint = (color: string, base: string, percent = 12) =>
  `color-mix(in srgb, ${color} ${percent}%, ${base})`;
