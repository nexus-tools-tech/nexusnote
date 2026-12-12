import { describe, it, expect } from 'vitest';
import {
  BUILTIN_THEMES,
  DEFAULT_THEME_ID,
  generateCssVars,
  generateWorkbenchCss,
  vscodeLight,
  vscodeDark,
  getDocumentAccentTheme,
} from '@nexus-note/theme';

describe('Theme system', () => {
  it('should have a single default built-in theme (old 11 themes replaced by workbench system)', () => {
    expect(BUILTIN_THEMES).toHaveLength(1);
  });

  it('the default theme should have required fields', () => {
    const theme = BUILTIN_THEMES[0];
    expect(theme.id).toBeTruthy();
    expect(theme.name).toBeTruthy();
    expect(theme.nameZh).toBeTruthy();
    expect(typeof theme.isDark).toBe('boolean');
    expect(theme.font.cjk).toBeTruthy();
    expect(theme.font.latin).toBeTruthy();
    expect(theme.font.mono).toBeTruthy();
    expect(theme.scale.h1).toBeGreaterThan(0);
    expect(theme.scale.body).toBeGreaterThan(0);
    expect(theme.scale.lineHeight).toBeGreaterThan(0);
    expect(theme.color.bg).toBeTruthy();
    expect(theme.color.fg).toBeTruthy();
    expect(theme.color.accent).toBeTruthy();
  });

  it('the default theme should have a unique id', () => {
    const ids = BUILTIN_THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("workbench color schemes default theme is light (since there's only one document default)", () => {
    // BUILTIN_THEMES only holds the single document preview defaults.
    // Dark/light switching is handled by vscode-light.ts / vscode-dark.ts workbench themes.
    expect(BUILTIN_THEMES[0].isDark).toBe(false);
  });

  it('DEFAULT_THEME_ID should reference an existing theme', () => {
    const theme = BUILTIN_THEMES.find((t) => t.id === DEFAULT_THEME_ID);
    expect(theme).toBeDefined();
  });

  it('generateCssVars should produce typography CSS custom properties only', () => {
    const theme = BUILTIN_THEMES[0];
    const css = generateCssVars(theme);
    expect(css).toContain(':root');
    expect(css).toContain('--font-cjk');
    expect(css).toContain('--scale-body');
    expect(css).not.toContain('--color-bg');
  });

  it('generateWorkbenchCss should include markdown preview tokens', () => {
    const lightCss = generateWorkbenchCss(vscodeLight, getDocumentAccentTheme('light', 'default'));
    const darkCss = generateWorkbenchCss(vscodeDark, getDocumentAccentTheme('dark', 'default'));
    for (const token of [
      '--md-font-size: 14px',
      '--md-font-size-code: calc(14px * 0.85)',
      '--md-font-family: var(--font-cjk',
      '--md-line-height: 22px',
      '--md-link: #0969da',
      '--md-foreground: #24292f',
      '--md-border: #d0d7de',
    ]) {
      expect(lightCss).toContain(token);
    }
    expect(darkCss).toContain('--md-link: #3794ff');
    expect(darkCss).toContain('--md-foreground: #cccccc');
  });

  it('default theme uses VS Code body size', () => {
    expect(BUILTIN_THEMES[0].scale.body).toBe(14);
    expect(BUILTIN_THEMES[0].scale.lineHeight).toBe(1.5);
  });

  it('generateWorkbenchCss should include extended shell tokens for light and dark', () => {
    const lightCss = generateWorkbenchCss(vscodeLight, getDocumentAccentTheme('light', 'default'));
    const darkCss = generateWorkbenchCss(vscodeDark, getDocumentAccentTheme('dark', 'default'));
    for (const token of [
      '--wb-panel-background',
      '--wb-focus-border',
      '--wb-statusbar-item-hover',
      '--wb-menu-background',
      '--wb-chat-user-background',
      '--wb-error-background',
    ]) {
      expect(lightCss).toContain(token);
      expect(darkCss).toContain(token);
    }
  });
});
