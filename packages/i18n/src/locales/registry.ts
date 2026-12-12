/**
 * Supported locale metadata — single source of truth for language list and Intl tags.
 */

export const LOCALE_REGISTRY = {
  en: {
    label: 'English',
    nativeLabel: 'English',
    intl: 'en-US',
    dir: 'ltr',
  },
  'zh-CN': {
    label: 'Chinese (Simplified)',
    nativeLabel: '简体中文',
    intl: 'zh-CN',
    dir: 'ltr',
  },
  'zh-TW': {
    label: 'Chinese (Traditional)',
    nativeLabel: '繁體中文',
    intl: 'zh-TW',
    dir: 'ltr',
  },
  ja: {
    label: 'Japanese',
    nativeLabel: '日本語',
    intl: 'ja-JP',
    dir: 'ltr',
  },
  ko: {
    label: 'Korean',
    nativeLabel: '한국어',
    intl: 'ko-KR',
    dir: 'ltr',
  },
  de: {
    label: 'German',
    nativeLabel: 'Deutsch',
    intl: 'de-DE',
    dir: 'ltr',
  },
  fr: {
    label: 'French',
    nativeLabel: 'Français',
    intl: 'fr-FR',
    dir: 'ltr',
  },
  es: {
    label: 'Spanish',
    nativeLabel: 'Español',
    intl: 'es-ES',
    dir: 'ltr',
  },
  'pt-BR': {
    label: 'Portuguese (Brazil)',
    nativeLabel: 'Português (Brasil)',
    intl: 'pt-BR',
    dir: 'ltr',
  },
  ru: {
    label: 'Russian',
    nativeLabel: 'Русский',
    intl: 'ru-RU',
    dir: 'ltr',
  },
} as const;

export type Locale = keyof typeof LOCALE_REGISTRY;
export type LocaleMode = 'auto' | Locale;

export const SUPPORTED_LOCALES = Object.keys(LOCALE_REGISTRY) as Locale[];

export function getLocaleMeta(locale: Locale) {
  return LOCALE_REGISTRY[locale];
}

export function getIntlTag(locale: Locale): string {
  return LOCALE_REGISTRY[locale].intl;
}
