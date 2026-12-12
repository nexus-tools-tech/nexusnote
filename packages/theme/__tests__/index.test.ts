import { describe, it, expect } from 'vitest';
import { BUILTIN_THEMES, DEFAULT_THEME_ID, generateCssVars, injectTheme } from '../src/index';

describe('Theme public API smoke test', () => {
  it('should export BUILTIN_THEMES as a single-element array (simplified)', () => {
    expect(Array.isArray(BUILTIN_THEMES)).toBe(true);
    expect(BUILTIN_THEMES.length).toBe(1);
    expect(BUILTIN_THEMES[0].id).toBe('default');
  });

  it('should export DEFAULT_THEME_ID as a string', () => {
    expect(typeof DEFAULT_THEME_ID).toBe('string');
    expect(DEFAULT_THEME_ID).toBe('default');
  });

  it('should export generateCssVars as a function', () => {
    expect(typeof generateCssVars).toBe('function');
  });

  it('should export injectTheme as a function', () => {
    expect(typeof injectTheme).toBe('function');
  });
});
