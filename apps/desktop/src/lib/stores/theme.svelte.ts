/**
 * Theme store — manages workbench color scheme and document accent.
 *
 * Refactored from the old 11-theme system to a VS Code-style workbench + accent model.
 * Persists preferences to localStorage and injects CSS variables at runtime.
 *
 * NOTE: applyAll() computes values directly instead of relying on $derived signals,
 * because Svelte 5 $derived in .svelte.ts may not synchronously invalidate when
 * the $state is changed and then read imperatively within the same call frame.
 */

import {
  vscodeLight,
  vscodeDark,
  getDocumentAccentTheme,
  injectWorkbenchTheme,
  injectTheme,
  BUILTIN_THEMES,
  resolveColorScheme,
  onSystemColorSchemeChange,
} from '@nexus-note/theme';
import type { ColorScheme, DocumentAccent } from '@nexus-note/theme';
import { getLogger, errorFields } from '@nexus-note/logger';

const log = getLogger('Theme');

// Storage keys
const COLOR_SCHEME_KEY = 'nexus-note-color-scheme';
const LEGACY_COLOR_SCHEME_KEY = 'md-editor-color-scheme';
const DOC_ACCENT_KEY = 'nexus-note-doc-accent';
const LEGACY_DOC_ACCENT_KEY = 'md-editor-doc-accent';

// ── State ───────────────────────────────────────────────────────────────

let colorScheme = $state<ColorScheme>(loadColorScheme());
let documentAccent = $state<DocumentAccent>(loadDocumentAccent());

// ── Loading ─────────────────────────────────────────────────────────────

function loadColorScheme(): ColorScheme {
  try {
    const stored = localStorage.getItem(COLOR_SCHEME_KEY) ?? localStorage.getItem(LEGACY_COLOR_SCHEME_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  } catch (e) {
    log.debug('Failed to read color scheme from storage', { ...errorFields(e) });
  }
  return 'system';
}

function loadDocumentAccent(): DocumentAccent {
  try {
    const stored = localStorage.getItem(DOC_ACCENT_KEY) ?? localStorage.getItem(LEGACY_DOC_ACCENT_KEY);
    if (stored === 'default' || stored === 'warm' || stored === 'nord' || stored === 'solarized')
      return stored;
  } catch (e) {
    log.debug('Failed to read document accent from storage', { ...errorFields(e) });
  }
  return 'default';
}

// ── Apply ───────────────────────────────────────────────────────────────

/**
 * Resolve the effective scheme from the stored color scheme.
 */
function getEffectiveSchemeImpl(): 'light' | 'dark' {
  return resolveColorScheme(colorScheme);
}

/**
 * Get the active workbench theme based on current color scheme.
 */
function getActiveWorkbenchTheme() {
  return getEffectiveSchemeImpl() === 'dark' ? vscodeDark : vscodeLight;
}

/**
 * Get the active document accent theme.
 */
function getActiveDocAccentTheme() {
  return getDocumentAccentTheme(getEffectiveSchemeImpl(), documentAccent);
}

function applyAll(): void {
  const scheme = getEffectiveSchemeImpl();
  const workbenchTheme = getActiveWorkbenchTheme();
  const docAccentTheme = getActiveDocAccentTheme();

  // Inject workbench theme (shell chrome + syntax tokens + document derived colors + --md-*)
  injectWorkbenchTheme(workbenchTheme, docAccentTheme);
  // Inject document typography tokens (--font-*, --scale-*) — colors come from workbench only
  injectTheme(BUILTIN_THEMES[0]);

  // Set body colors
  document.body.style.backgroundColor = workbenchTheme.workbench.editorBackground;
  document.body.style.color = workbenchTheme.workbench.editorForeground;
  document.documentElement.dataset.colorScheme = scheme;

  // Sync Tauri window theme
  try {
    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        getCurrentWindow()
          .setTheme(scheme)
          .catch((e) => log.warn('Theme apply failed', { scheme, ...errorFields(e) }));
      })
      .catch((e) => log.debug('Tauri window API unavailable', { ...errorFields(e) }));
  } catch (e) {
    log.debug('Tauri window theme sync skipped', { ...errorFields(e) });
  }

  log.info('Theme applied', { scheme, accent: documentAccent });
}

// Apply initial theme immediately
applyAll();

// ── System preference listener ──────────────────────────────────────────

if (typeof window !== 'undefined') {
  onSystemColorSchemeChange(() => {
    if (colorScheme === 'system') {
      applyAll();
    }
  });
}

// ── Actions ─────────────────────────────────────────────────────────────

export function setColorScheme(scheme: ColorScheme): void {
  colorScheme = scheme;
  try {
    localStorage.setItem(COLOR_SCHEME_KEY, scheme);
  } catch (e) {
    log.debug('Failed to persist color scheme', { scheme, ...errorFields(e) });
  }
  applyAll();
  log.debug('Color scheme changed', { scheme });
}

export function setDocumentAccent(accent: DocumentAccent): void {
  documentAccent = accent;
  try {
    localStorage.setItem(DOC_ACCENT_KEY, accent);
  } catch (e) {
    log.debug('Failed to persist document accent', { accent, ...errorFields(e) });
  }
  applyAll();
  log.debug('Document accent changed', { accent });
}

// ── Accessors ───────────────────────────────────────────────────────────

export function getColorScheme(): ColorScheme {
  return colorScheme;
}

export function getDocumentAccent(): DocumentAccent {
  return documentAccent;
}

export function getEffectiveScheme(): 'light' | 'dark' {
  return getEffectiveSchemeImpl();
}
