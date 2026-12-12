/**
 * Ephemeral modal UI state — module-level so it survives the
 * I18nBridge {#key} remount when the interface language changes.
 * (Component-local $state would reset nav/search text on every switch.)
 */

export type PreferencesNavId =
  | 'general'
  | 'editor'
  | 'appearance'
  | 'preview'
  | 'advanced'
  | 'updates'
  | 'ai';

// ── Preferences modal ──────────────────────────────────────────────

let prefsNav = $state<PreferencesNavId>('general');
let prefsSearch = $state('');

export function getPreferencesNav(): PreferencesNavId {
  return prefsNav;
}

export function setPreferencesNav(nav: PreferencesNavId): void {
  prefsNav = nav;
}

export function getPreferencesSearch(): string {
  return prefsSearch;
}

export function setPreferencesSearch(query: string): void {
  prefsSearch = query;
}

export function clearPreferencesSearch(): void {
  prefsSearch = '';
}

// ── Command palette ────────────────────────────────────────────────

let paletteSearch = $state('');

export function getPaletteSearch(): string {
  return paletteSearch;
}

export function setPaletteSearch(query: string): void {
  paletteSearch = query;
}

export function clearPaletteSearch(): void {
  paletteSearch = '';
}

// ── Keyboard shortcuts modal ───────────────────────────────────────

let shortcutsSearch = $state('');

export function getShortcutsSearch(): string {
  return shortcutsSearch;
}

export function setShortcutsSearch(query: string): void {
  shortcutsSearch = query;
}

export function clearShortcutsSearch(): void {
  shortcutsSearch = '';
}
