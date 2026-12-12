/**
 * Built-in themes — simplified to a single default document theme.
 *
 * Previously 11 themes here were removed as part of the VS Code-style
 * workbench theme migration. Document preview settings (font, scale, layout)
 * are now managed by the settings store. This single theme provides the
 * base CSS variable defaults for the document preview area.
 *
 * See also: themes/vscode-light.ts, themes/vscode-dark.ts, themes/document-variants.ts
 */
import type { ThemeTokens } from './tokens';

export const BUILTIN_THEMES: ThemeTokens[] = [
  {
    id: 'default',
    name: 'Default',
    nameZh: '默认',
    isDark: false,
    font: {
      cjk: '"Segoe UI", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif',
      latin: '"Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif',
      mono: 'Consolas, "Courier New", monospace',
    },
    scale: { h1: 2, h2: 1.5, h3: 1.25, body: 14, lineHeight: 1.5 },
    layout: { maxWidth: '980px', paragraphSpacing: '16px' },
    color: {
      bg: '#ffffff',
      fg: '#24292f',
      accent: '#0969da',
      codeBg: 'rgba(175, 184, 193, 0.2)',
      selection: '#c6e1ff',
      sidebarBg: '#f6f8fa',
      sidebarFg: '#57606a',
      border: '#d0d7de',
      mathBg: '#f6f8fa',
    },
    cjk: { punctuationKerning: true, latinSpacing: true },
  },
];

export const DEFAULT_THEME_ID = 'default';
