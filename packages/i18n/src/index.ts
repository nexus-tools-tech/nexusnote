/**
 * Internationalization (i18n) �?lightweight frontend-only localization.
 */

import { getLogger, errorFields } from '@nexus-note/logger';
import {
  LOCALE_REGISTRY,
  SUPPORTED_LOCALES,
  getIntlTag,
  type Locale,
  type LocaleMode,
} from './locales/registry.js';
import enJson from './locales/en.json';
import zhCNJson from './locales/zh-CN.json';
import zhTWJson from './locales/zh-TW.json';
import jaJson from './locales/ja.json';
import koJson from './locales/ko.json';
import deJson from './locales/de.json';
import frJson from './locales/fr.json';
import esJson from './locales/es.json';
import ptBRJson from './locales/pt-BR.json';
import ruJson from './locales/ru.json';

export type { Locale, LocaleMode };
export {
  LOCALE_REGISTRY,
  SUPPORTED_LOCALES,
  getLocaleMeta,
  getIntlTag,
} from './locales/registry.js';

const log = getLogger('I18n');

export interface I18nMessages {
  [key: string]: string;
}

export type SplashKey =
  | 'starting'
  | 'loadingLocale'
  | 'loadingApp'
  | 'mountingUi'
  | 'startupFailed';

const SPLASH_KEY_MAP: Record<SplashKey, string> = {
  starting: 'splash.starting',
  loadingLocale: 'splash.loadingLocale',
  loadingApp: 'splash.loadingApp',
  mountingUi: 'splash.mountingUi',
  startupFailed: 'splash.startupFailed',
};

function extractSplash(msgs: I18nMessages): I18nMessages {
  const out: I18nMessages = {};
  for (const msgKey of Object.values(SPLASH_KEY_MAP)) {
    if (msgs[msgKey]) out[msgKey] = msgs[msgKey];
  }
  return out;
}

/** Synchronous splash strings for bootstrap (before async locale load). */
const SPLASH_BY_LOCALE: Record<Locale, I18nMessages> = {
  en: extractSplash(enJson),
  'zh-CN': extractSplash(zhCNJson),
  'zh-TW': extractSplash(zhTWJson),
  ja: extractSplash(jaJson),
  ko: extractSplash(koJson),
  de: extractSplash(deJson),
  fr: extractSplash(frJson),
  es: extractSplash(esJson),
  'pt-BR': extractSplash(ptBRJson),
  ru: extractSplash(ruJson),
};

let currentLocale: Locale = 'en';
let messages: I18nMessages = {};
let fallbackMessages: I18nMessages = {};
let loaded = false;
let fallbackLoaded = false;

const localeOverrides: Partial<Record<Locale, I18nMessages>> = {};
const localeListeners = new Set<() => void>();
const warnedMissingKeys = new Set<string>();

/** Register distribution-specific localization overrides (e.g. commercial host UI strings). */
export function registerLocaleOverrides(
  overrides: Partial<Record<Locale, I18nMessages>>,
): void {
  for (const [lc, entries] of Object.entries(overrides) as Array<[Locale, I18nMessages | undefined]>) {
    if (!entries) continue;
    localeOverrides[lc] = { ...(localeOverrides[lc] ?? {}), ...entries };
  }
  notifyLocaleChange();
}

function notifyLocaleChange(): void {
  for (const listener of localeListeners) {
    listener();
  }
}

export function onLocaleChange(listener: () => void): () => void {
  localeListeners.add(listener);
  return () => localeListeners.delete(listener);
}

/** Map navigator.language to the nearest supported locale. */
export function resolveLocaleFromNavigator(lang: string): Locale {
  const normalized = lang.replace(/_/g, '-').toLowerCase();

  if (normalized.startsWith('zh')) {
    if (
      normalized === 'zh-tw' ||
      normalized === 'zh-hk' ||
      normalized === 'zh-mo' ||
      normalized.startsWith('zh-hant')
    ) {
      return 'zh-TW';
    }
    return 'zh-CN';
  }
  if (normalized.startsWith('ja')) return 'ja';
  if (normalized.startsWith('ko')) return 'ko';
  if (normalized.startsWith('de')) return 'de';
  if (normalized.startsWith('fr')) return 'fr';
  if (normalized.startsWith('es')) return 'es';
  if (normalized.startsWith('pt')) return 'pt-BR';
  if (normalized.startsWith('ru')) return 'ru';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';

  const exact = SUPPORTED_LOCALES.find((lc) => lc.toLowerCase() === normalized);
  if (exact) return exact;

  return 'en';
}

let nativeSystemLocale: string | null = null;

export function setNativeSystemLocale(locale: string | null): void {
  nativeSystemLocale = locale;
}

export function getNativeSystemLocale(): string | null {
  return nativeSystemLocale;
}

export function resolveLocale(mode: LocaleMode): Locale {
  if (mode !== 'auto') return mode;
  try {
    if (nativeSystemLocale) {
      const matched = resolveLocaleFromNavigator(nativeSystemLocale);
      if (matched !== 'en' || nativeSystemLocale.toLowerCase().startsWith('en')) {
        return matched;
      }
    }
    if (typeof navigator !== 'undefined') {
      if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
        for (const lang of navigator.languages) {
          const matched = resolveLocaleFromNavigator(lang);
          if (matched !== 'en' || lang.toLowerCase().startsWith('en')) {
            return matched;
          }
        }
      }
      return resolveLocaleFromNavigator(navigator.language);
    }
    return 'en';
  } catch {
    return 'en';
  }
}

export function isLocaleSupported(locale: string): locale is Locale {
  return locale in LOCALE_REGISTRY;
}

const localeLoaders: Record<Locale, () => Promise<I18nMessages>> = {
  en: () => import('./locales/en.json').then((m) => m.default ?? m),
  'zh-CN': () => import('./locales/zh-CN.json').then((m) => m.default ?? m),
  'zh-TW': () => import('./locales/zh-TW.json').then((m) => m.default ?? m),
  ja: () => import('./locales/ja.json').then((m) => m.default ?? m),
  ko: () => import('./locales/ko.json').then((m) => m.default ?? m),
  de: () => import('./locales/de.json').then((m) => m.default ?? m),
  fr: () => import('./locales/fr.json').then((m) => m.default ?? m),
  es: () => import('./locales/es.json').then((m) => m.default ?? m),
  'pt-BR': () => import('./locales/pt-BR.json').then((m) => m.default ?? m),
  ru: () => import('./locales/ru.json').then((m) => m.default ?? m),
};

async function ensureFallbackMessages(): Promise<void> {
  if (fallbackLoaded) return;
  try {
    fallbackMessages = await localeLoaders.en();
    fallbackLoaded = true;
  } catch {
    fallbackMessages = {};
  }
}

function syncDocumentLang(locale: Locale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = getIntlTag(locale);
    document.documentElement.dir = LOCALE_REGISTRY[locale].dir;
  }
}

export async function loadLocale(locale: Locale): Promise<I18nMessages> {
  const loader = localeLoaders[locale];
  if (!loader) {
    log.warn('Locale not supported, falling back to en', { locale });
    return loadLocale('en');
  }

  await ensureFallbackMessages();

  try {
    const msgs = await loader();
    messages = msgs;
    currentLocale = locale;
    loaded = true;
    syncDocumentLang(locale);
    log.info('Locale loaded', { locale, keyCount: Object.keys(msgs).length });
    notifyLocaleChange();
    return msgs;
  } catch (e) {
    log.error('Failed to load locale, falling back to en', { locale, ...errorFields(e) });
    if (locale !== 'en') {
      return loadLocale('en');
    }
    messages = fallbackMessages;
    return messages;
  }
}

function interpolate(template: string, args?: Record<string, string | number>): string {
  if (!args) return template;
  let result = template;
  for (const [k, v] of Object.entries(args)) {
    result = result.replaceAll(`{${k}}`, String(v));
  }
  return result;
}

export function t(key: string, args?: Record<string, string | number>): string {
  const value = localeOverrides[currentLocale]?.[key] ?? messages[key];
  if (value) {
    return interpolate(value, args);
  }

  const fallback = localeOverrides.en?.[key] ?? fallbackMessages[key];
  if (fallback) {
    if (import.meta.env?.DEV && currentLocale !== 'en' && !warnedMissingKeys.has(key)) {
      warnedMissingKeys.add(key);
      console.warn(`[i18n] missing key in ${currentLocale}, using en fallback:`, key);
    }
    return interpolate(fallback, args);
  }

  if (import.meta.env?.DEV && !warnedMissingKeys.has(key)) {
    warnedMissingKeys.add(key);
    console.warn('[i18n] missing key:', key);
  }
  return key;
}

/** Bootstrap splash strings �?synchronous lookup before async locale load. */
export function getSplashMessage(key: SplashKey, mode: LocaleMode = 'auto'): string {
  const msgKey = SPLASH_KEY_MAP[key];
  const locale = resolveLocale(mode);
  const splashMsgs = SPLASH_BY_LOCALE[locale] ?? SPLASH_BY_LOCALE.en;
  return splashMsgs[msgKey] ?? SPLASH_BY_LOCALE.en[msgKey] ?? key;
}

export function getLocale(): Locale {
  return currentLocale;
}

export function isLoaded(): boolean {
  return loaded;
}

export { formatDateTime, formatBytes } from './format.js';
