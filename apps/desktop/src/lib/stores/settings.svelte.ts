/**
 * Editor settings store — ported from the original React types.ts EditorSettings.
 * Persisted to localStorage (manual save pattern, no $effect).
 */

import {
  getLogger,
  setLogLevel,
  LogLevel,
  type LogLevelValue,
  errorFields,
} from '@nexus-note/logger';
import {
  loadLocale,
  resolveLocale,
  isLocaleSupported,
  getLocale,
  type LocaleMode,
} from '@nexus-note/i18n';
import { backupLanguage, readBackedUpLanguage } from './language-backup';

const log = getLogger('Settings');

const STORAGE_KEY = 'nexus-note-settings';
const LEGACY_STORAGE_KEY = 'md-editor-settings';
const AUTO_DOWNLOAD_DEFAULT_MIGRATED_KEY = 'nexusnote-auto-download-default-v1';

export interface EditorSettings {
  typewriterMode: boolean;
  focusMode: boolean;
  fontSize: number;
  lineHeight: number;
  fontFamily: 'sans' | 'serif' | 'mono';
  editorWidth: 'compact' | 'standard' | 'spacious' | 'expanded';
  autoSave: boolean;
  /** TextViewer (plain text/code) only — Milkdown Crepe has no line numbers. */
  showLineNumbers: boolean;
  /** TextViewer (plain text/code) — soft word wrapping. */
  wordWrap: boolean;
  language: LocaleMode;
  mathJaxCompatMode: boolean;
  mathMacros: Record<string, string>;
  customCssPath: string;
  /** Enable KaTeX / math in Milkdown Crepe. */
  renderMath: boolean;
  /** Enable Mermaid preview in code blocks. */
  renderMermaid: boolean;
  logLevel: LogLevelValue;
  /** P0-7: automatically check for updates on startup + interval. */
  autoCheckUpdates: boolean;
  /** P0-7: automatically download once an update is found (default on). */
  autoDownloadUpdates: boolean;
  /** Crash & bug report upload policy: 'ask' (prompt on crash), 'always' (silent send), 'never' (disabled). */
  crashReporting: 'ask' | 'always' | 'never';
  /** External file modification policy for clean tabs: 'ask' (prompt to update) | 'autoReload' (reload and toast). */
  externalChangeBehavior: 'ask' | 'autoReload';
  /** Optional custom Sentry DSN override. */
  sentryDsn: string;
}

const defaults: EditorSettings = {
  typewriterMode: false,
  focusMode: false,
  fontSize: 14,
  lineHeight: 1.6,
  fontFamily: 'sans',
  editorWidth: 'standard',
  autoSave: true,
  showLineNumbers: true,
  wordWrap: true,
  language: 'auto',
  mathJaxCompatMode: false,
  mathMacros: {},
  customCssPath: '',
  renderMath: true,
  renderMermaid: true,
  logLevel: 'info',
  autoCheckUpdates: true,
  autoDownloadUpdates: true,
  crashReporting: 'ask',
  externalChangeBehavior: 'ask',
  sentryDsn: '',
};

/**
 * Legacy display defaults shipped in earlier Cursor-alignment rounds
 * (16 → 15 → 14 → 13 → 12 → 14). A stored value equal to one of these is
 * indistinguishable from "user never touched it", so migrate it forward
 * to the current default — otherwise default-only changes never visibly
 * apply to existing installs (stored value always wins the merge).
 * Explicit user choices outside this set are always preserved.
 */
const LEGACY_FONT_SIZES = [12, 13, 15, 16];
const LEGACY_LINE_HEIGHTS = [1.7];

function load(): EditorSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      log.debug('Loading settings from storage');
      const merged = { ...defaults, ...parsed };
      if (merged.language !== 'auto' && !isLocaleSupported(merged.language)) {
        merged.language = 'auto';
      }
      let migrated = false;
      if (
        typeof parsed.fontSize === 'number' &&
        parsed.fontSize !== defaults.fontSize &&
        LEGACY_FONT_SIZES.includes(parsed.fontSize)
      ) {
        merged.fontSize = defaults.fontSize;
        migrated = true;
      }
      if (
        typeof parsed.lineHeight === 'number' &&
        parsed.lineHeight !== defaults.lineHeight &&
        LEGACY_LINE_HEIGHTS.includes(parsed.lineHeight)
      ) {
        merged.lineHeight = defaults.lineHeight;
        migrated = true;
      }
      if (
        parsed.autoDownloadUpdates === false &&
        localStorage.getItem(AUTO_DOWNLOAD_DEFAULT_MIGRATED_KEY) !== '1'
      ) {
        merged.autoDownloadUpdates = true;
        migrated = true;
      }
      try {
        localStorage.setItem(AUTO_DOWNLOAD_DEFAULT_MIGRATED_KEY, '1');
      } catch {
        /* ignore */
      }
      if (migrated) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        } catch {
          /* quota failure — keep in-memory migration only */
        }
        log.debug('Migrated legacy settings defaults', {
          fontSize: merged.fontSize,
          lineHeight: merged.lineHeight,
          autoDownloadUpdates: merged.autoDownloadUpdates,
        });
      }
      return merged;
    }
    try {
      localStorage.setItem(AUTO_DOWNLOAD_DEFAULT_MIGRATED_KEY, '1');
    } catch {
      /* ignore */
    }
  } catch (e) {
    log.warn('Failed to parse saved settings (using defaults)', { ...errorFields(e) });
  }
  return { ...defaults };
}

function persist(s: EditorSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    localStorage.setItem(AUTO_DOWNLOAD_DEFAULT_MIGRATED_KEY, '1');
    log.debug('Settings persisted');
  } catch (e) {
    log.warn('Failed to persist settings (storage quota may be exceeded)', { ...errorFields(e) });
  }
  // Backend mirror — localStorage stays primary; the mirror is only read
  // when localStorage has no usable language (see restoreLanguageFromBackup).
  void backupLanguage(s.language);
}

/**
 * Adopt the backend-mirrored language when localStorage has no usable one
 * (cleared site data, private mode, quota failure, corrupt JSON).
 * No-op whenever the primary source is healthy.
 */
export async function restoreLanguageFromBackup(): Promise<void> {
  let usable = false;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<EditorSettings>;
      usable =
        parsed.language === 'auto' ||
        (typeof parsed.language === 'string' && isLocaleSupported(parsed.language));
    }
  } catch {
    usable = false;
  }
  if (usable) return;

  const backedUp = await readBackedUpLanguage();
  if (backedUp && backedUp !== s.language) {
    s = { ...s, language: backedUp };
    persist(s);
    log.info('Restored language from backend backup', { language: backedUp });
  }
}

// ── Runes state ──────────────────────────────────────────────────

let s = $state<EditorSettings>(load());

const CUSTOM_CSS_LINK_ID = 'nexusnote-custom-css';

async function applyCustomCss(path: string): Promise<void> {
  document.getElementById(CUSTOM_CSS_LINK_ID)?.remove();

  const trimmed = path.trim();
  if (!trimmed) return;

  try {
    const { convertFileSrc } = await import('@tauri-apps/api/core');
    const link = document.createElement('link');
    link.id = CUSTOM_CSS_LINK_ID;
    link.rel = 'stylesheet';
    link.href = convertFileSrc(trimmed);
    document.head.appendChild(link);
    log.debug('Applied custom CSS', { path: trimmed });
  } catch (e) {
    log.warn('Failed to apply custom CSS', { path: trimmed, ...errorFields(e) });
  }
}

let languageChain: Promise<void> = Promise.resolve();

async function applyLanguage(mode: LocaleMode): Promise<void> {
  const target = mode !== 'auto' && !isLocaleSupported(mode) ? 'auto' : mode;
  // Serialize locale switches so rapid toggles (zh-CN → ja) can't resolve
  // out of order and leave the UI on a stale language.
  languageChain = languageChain
    .then(async () => {
      await loadLocale(resolveLocale(target));
    })
    .catch(async (e) => {
      log.warn('Failed to switch language', { mode: target, ...errorFields(e) });
      try {
        const { showUserError } = await import('./ui.svelte');
        showUserError(e, 'settings.language');
      } catch {
        /* toast is best-effort — language state itself is already consistent */
      }
    });
  await languageChain;
}

function applyLogLevel(level: LogLevelValue): void {
  const map: Record<LogLevelValue, LogLevel> = {
    trace: LogLevel.TRACE,
    debug: LogLevel.DEBUG,
    info: LogLevel.INFO,
    warn: LogLevel.WARN,
    error: LogLevel.ERROR,
  };
  const consoleLevel = map[level] ?? LogLevel.INFO;
  // File keeps INFO floor unless user explicitly enables trace/debug
  const fileLevel =
    consoleLevel === LogLevel.TRACE || consoleLevel === LogLevel.DEBUG
      ? consoleLevel
      : LogLevel.INFO;
  setLogLevel(consoleLevel, { fileLevel });
}

/** Apply persisted side effects (custom CSS, locale, log level). Call once at startup. */
export async function applySettingsSideEffects(): Promise<void> {
  applyLogLevel(s.logLevel);
  await restoreLanguageFromBackup();
  await Promise.all([applyCustomCss(s.customCssPath), applyLanguage(s.language)]);
  startSystemLanguageWatcher();
}

let languageWatcherStarted = false;

/**
 * Follow the OS language at runtime while the mode is 'auto'.
 * Browsers fire `languagechange` on window when the user reorders system
 * preferred languages; focus/visibility checks cover webviews that miss it
 * (e.g. changed while the window was unfocused). Explicitly chosen languages
 * are never overridden.
 */
export function startSystemLanguageWatcher(): void {
  if (languageWatcherStarted || typeof window === 'undefined') return;
  languageWatcherStarted = true;

  const followSystemLanguage = (): void => {
    try {
      if (s.language !== 'auto') return;
      const next = resolveLocale('auto');
      if (next !== getLocale()) {
        log.info('System language changed, following', { locale: next });
        void applyLanguage('auto');
      }
    } catch {
      /* navigator unavailable — ignore */
    }
  };

  window.addEventListener('languagechange', followSystemLanguage);
  window.addEventListener('focus', followSystemLanguage);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) followSystemLanguage();
    });
  }
}

// ── Actions ──────────────────────────────────────────────────────

export function updateSettings(patch: Partial<EditorSettings>): void {
  if (
    patch.language !== undefined &&
    patch.language !== 'auto' &&
    !isLocaleSupported(patch.language)
  ) {
    log.warn('Unsupported language ignored, falling back to auto', {
      language: patch.language,
    });
    patch = { ...patch, language: 'auto' };
  }
  s = { ...s, ...patch };
  persist(s);

  if ('customCssPath' in patch) {
    applyCustomCss(s.customCssPath);
  }
  if ('language' in patch) {
    void applyLanguage(s.language);
  }
  if ('logLevel' in patch) {
    applyLogLevel(s.logLevel);
  }
}

export function resetSettings(): void {
  s = { ...defaults };
  persist(s);
  void applyCustomCss('');
  void applyLanguage(s.language);
  applyLogLevel(s.logLevel);
}

export function getSettings(): EditorSettings {
  return s;
}

// Width mapping for CSS — strictly ascending compact < standard <
// spacious < expanded (spacious duplicated standard's 95% before, making
// the档 a no-op; standard returns to 80% so the ladder is monotonic).
export const editorWidthMap: Record<string, string> = {
  compact: '60%',
  standard: '80%',
  spacious: '95%',
  expanded: '100%',
};
