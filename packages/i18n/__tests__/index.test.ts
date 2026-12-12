import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  resolveLocale,
  resolveLocaleFromNavigator,
  setNativeSystemLocale,
  getNativeSystemLocale,
  isLocaleSupported,
  t,
  loadLocale,
  getSplashMessage,
  getLocale,
  SUPPORTED_LOCALES,
} from '../src/index';
import { formatBytes, formatDateTime } from '../src/format';
import en from '../src/locales/en.json';

describe('resolveLocale', () => {
  it('prioritizes nativeSystemLocale from OS when available', () => {
    setNativeSystemLocale('ja-JP');
    expect(getNativeSystemLocale()).toBe('ja-JP');
    expect(resolveLocale('auto')).toBe('ja');
    setNativeSystemLocale(null);
  });

  it('returns explicit locale modes', () => {
    expect(resolveLocale('en')).toBe('en');
    expect(resolveLocale('zh-CN')).toBe('zh-CN');
  });

  it('detects zh from navigator', () => {
    vi.stubGlobal('navigator', { language: 'zh-CN' });
    expect(resolveLocale('auto')).toBe('zh-CN');
    vi.unstubAllGlobals();
  });

  it('defaults to en for non-zh navigator', () => {
    vi.stubGlobal('navigator', { language: 'en-US' });
    expect(resolveLocale('auto')).toBe('en');
    vi.unstubAllGlobals();
  });
});

describe('resolveLocaleFromNavigator', () => {
  const cases: Array<[string, string]> = [
    ['zh-CN', 'zh-CN'],
    ['zh-TW', 'zh-TW'],
    ['zh-HK', 'zh-TW'],
    ['ja-JP', 'ja'],
    ['ko-KR', 'ko'],
    ['de-DE', 'de'],
    ['fr-FR', 'fr'],
    ['es-ES', 'es'],
    ['pt-BR', 'pt-BR'],
    ['pt-PT', 'pt-BR'],
    ['ru-RU', 'ru'],
    ['en-US', 'en'],
    ['xx-YY', 'en'],
  ];
  for (const [input, expected] of cases) {
    it(`maps ${input} → ${expected}`, () => {
      expect(resolveLocaleFromNavigator(input)).toBe(expected);
    });
  }
});

describe('isLocaleSupported', () => {
  it('accepts all shipped locales and rejects garbage', () => {
    for (const lc of SUPPORTED_LOCALES) {
      expect(isLocaleSupported(lc)).toBe(true);
    }
    expect(isLocaleSupported('xx')).toBe(false);
    expect(isLocaleSupported('')).toBe(false);
  });
});

describe('getSplashMessage', () => {
  it('returns localized splash strings', () => {
    expect(getSplashMessage('starting', 'en')).toBe('Starting...');
    expect(getSplashMessage('starting', 'zh-CN')).toBe('正在启动...');
  });
});

describe('t()', () => {
  beforeEach(async () => {
    await loadLocale('en');
  });

  it('translates known keys', () => {
    expect(t('common.cancel')).toBe('Cancel');
  });

  it('replaces placeholders', () => {
    expect(t('search.lineNumber', { line: 3 })).toBe('Line 3');
  });

  it('returns key when missing', () => {
    expect(t('nonexistent.key.xyz')).toBe('nonexistent.key.xyz');
  });
});

describe('loadLocale', () => {
  it('loads en locale messages', async () => {
    const msgs = await loadLocale('en');
    expect(Object.keys(msgs).length).toBeGreaterThan(100);
  });

  it('falls back to en for unsupported locales', async () => {
    const msgs = await loadLocale('xx' as never);
    expect(getLocale()).toBe('en');
    expect(Object.keys(msgs).length).toBeGreaterThan(100);
  });

  it('every shipped locale loads and resolves core keys', async () => {
    for (const lc of SUPPORTED_LOCALES) {
      const msgs = await loadLocale(lc);
      expect(Object.keys(msgs).length).toBe(Object.keys(en).length);
      // Core chrome must never render raw keys:
      expect(msgs['preferences.language']).toBeTruthy();
      expect(msgs['common.close']).toBeTruthy();
    }
    await loadLocale('en');
  });
});

describe('format', () => {
  it('formatBytes handles B/KB/MB/GB/TB and bad input', () => {
    expect(formatBytes(0, 'en')).toBe('0 B');
    expect(formatBytes(512, 'en')).toContain('B');
    expect(formatBytes(2048, 'en')).toContain('KB');
    expect(formatBytes(5 * 1024 * 1024, 'en')).toContain('MB');
    expect(formatBytes(2 * 1024 * 1024 * 1024, 'en')).toContain('GB');
    expect(formatBytes(3 * 1024 * 1024 * 1024 * 1024, 'en')).toContain('TB');
    expect(formatBytes(NaN, 'en')).toBe('0 B');
  });

  it('formatDateTime is locale-aware', () => {
    const d = new Date(2026, 0, 15, 10, 30);
    const enStr = formatDateTime(d, 'en');
    const deStr = formatDateTime(d, 'de');
    expect(enStr).toContain('2026');
    expect(deStr).toContain('2026');
    expect(enStr).not.toBe(deStr);
  });
});
