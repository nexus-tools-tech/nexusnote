/**
 * Color scheme utilities — resolve 'system' to actual scheme and listen for changes.
 *
 * Extracted from the theme store to provide a standalone module that can be
 * imported by both the theme system and other consumers.
 */

import type { ColorScheme } from './workbench-tokens';

/**
 * Resolve a ColorScheme ('light' | 'dark' | 'system') to a concrete 'light' or 'dark'.
 * When 'system', reads the user's `prefers-color-scheme` media query.
 */
export function resolveColorScheme(scheme: ColorScheme): 'light' | 'dark' {
  if (scheme === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light'; // SSR / non-browser fallback
  }
  return scheme;
}

/**
 * Listen for changes to the system color scheme preference.
 *
 * Returns a cleanup function that removes the listener.
 * Call it on teardown or when the consumer is no longer interested.
 *
 * @param callback — called with the new effective scheme ('light' | 'dark')
 *                  whenever the system preference changes.
 */
export function onSystemColorSchemeChange(
  callback: (scheme: 'light' | 'dark') => void,
): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {}; // no-op outside browser
  }

  const mql = window.matchMedia('(prefers-color-scheme: dark)');

  const handler = (e: MediaQueryListEvent): void => {
    callback(e.matches ? 'dark' : 'light');
  };

  // Use the modern API; fall back to addListener for Safari < 14
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  } else if (typeof mql.addListener === 'function') {
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }

  return () => {};
}

/**
 * Get the current system color scheme synchronously.
 * Returns null outside a browser context.
 */
export function getSystemColorScheme(): 'light' | 'dark' | null {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return null;
}
