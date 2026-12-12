/**
 * UI state store — shared signals between App.svelte shell and child components.
 */

import { getLogger, journalInfo } from '@nexus-note/logger';
import { mapAppError } from '../errors/mapAppError';

const log = getLogger('UI');

// ── Sidebar view state ────────────────────────────────────────────────

export type SidebarView = 'explorer' | 'outline' | 'frontmatter' | 'search';

let activeSidebarView = $state<SidebarView>('explorer');

export function getActiveSidebarView(): SidebarView {
  return activeSidebarView;
}

export function setActiveSidebarView(view: SidebarView): void {
  activeSidebarView = view;
  log.debug('Switched sidebar view', { view });
}

// ── Find / Replace signal ───────────────────────────────────────────

let showFindReplace = $state(false);
let findReplaceTick = $state(0);

export function getShowFindReplace(): boolean {
  return showFindReplace;
}

export function getFindReplaceTick(): number {
  return findReplaceTick;
}

/** Toggle on (used by App shell's Edit > Find / Replace). */
export function requestFindReplace(): void {
  showFindReplace = true;
  findReplaceTick++;
  log.debug('Requested find and replace panel');
}

/** Consumed by viewer component after it opens the bar. */
export function consumeFindReplaceRequest(): boolean {
  const v = showFindReplace;
  showFindReplace = false;
  return v;
}

// ── Sidebar visibility ──────────────────────────────────────────────

let sidebarVisible = $state(true);

export function getSidebarVisible(): boolean {
  return sidebarVisible;
}

export function toggleSidebar(): void {
  sidebarVisible = !sidebarVisible;
  log.debug('Toggled sidebar visibility', { visible: sidebarVisible });
}

export function setSidebarVisible(v: boolean): void {
  sidebarVisible = v;
}

// ── Modal triggers ──────────────────────────────────────────────────

let commandPaletteOpen = $state(false);
let preferencesOpen = $state(false);
let preferencesNav = $state<
  'general' | 'editor' | 'appearance' | 'preview' | 'advanced' | 'updates' | 'ai' | null
>(null);
let exportOpen = $state(false);
let snapshotsOpen = $state(false);

export function getCommandPaletteOpen(): boolean {
  return commandPaletteOpen;
}
export function openCommandPalette(): void {
  commandPaletteOpen = true;
  log.debug('Opened command palette');
}
export function closeCommandPalette(): void {
  commandPaletteOpen = false;
}
export function toggleCommandPalette(): void {
  commandPaletteOpen = !commandPaletteOpen;
  log.debug('Toggled command palette', { open: commandPaletteOpen });
}

export function getPreferencesOpen(): boolean {
  return preferencesOpen;
}
export function openPreferences(): void {
  preferencesOpen = true;
  preferencesNav = null;
  log.debug('Opened preferences');
}
export function openPreferencesToAi(): void {
  preferencesNav = 'ai';
  preferencesOpen = true;
  log.debug('Opened preferences → AI');
}
export function consumePreferencesNav(): typeof preferencesNav {
  const nav = preferencesNav;
  preferencesNav = null;
  return nav;
}
export function peekPreferencesNav(): typeof preferencesNav {
  return preferencesNav;
}
export function closePreferences(): void {
  preferencesOpen = false;
  preferencesNav = null;
}

export function getExportOpen(): boolean {
  return exportOpen;
}
export function openExport(): void {
  exportOpen = true;
  log.debug('Opened export');
}
export function closeExport(): void {
  exportOpen = false;
}

export function getSnapshotsOpen(): boolean {
  return snapshotsOpen;
}
export function openSnapshots(): void {
  snapshotsOpen = true;
  log.debug('Opened version history');
}
export function closeSnapshots(): void {
  snapshotsOpen = false;
}

// ── Keyboard Shortcuts modal ────────────────────────────────────────────

let keyboardShortcutsOpen = $state(false);

export function getKeyboardShortcutsOpen(): boolean {
  return keyboardShortcutsOpen;
}
export function openKeyboardShortcuts(): void {
  keyboardShortcutsOpen = true;
  log.debug('Opened keyboard shortcuts reference');
}
export function closeKeyboardShortcuts(): void {
  keyboardShortcutsOpen = false;
}

// ── User-visible error banner ───────────────────────────────────────

let userError = $state<string | null>(null);
let userErrorTimer: ReturnType<typeof setTimeout> | null = null;

export function showUserError(err: unknown, source?: string): void {
  userError = mapAppError(err);
  // Every user-visible toast is journaled with its trigger site + final
  // text, so a confusing toast (e.g. raw model text passed through the
  // mapAppError short-text fallback) can be traced back to its source.
  journalInfo('ui.toast.shown', {
    ...(source ? { source } : {}),
    message: (userError ?? '').slice(0, 160),
  });
  if (userErrorTimer) clearTimeout(userErrorTimer);
  userErrorTimer = setTimeout(() => {
    userError = null;
    userErrorTimer = null;
  }, 8000);
}

export function getUserError(): string | null {
  return userError;
}

export function clearUserError(): void {
  userError = null;
  if (userErrorTimer) {
    clearTimeout(userErrorTimer);
    userErrorTimer = null;
  }
}
