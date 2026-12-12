/**
 * Mermaid themeVariables derived from VS Code / Cursor workbench colors.
 *
 * Mirrors extensions/mermaid-markdown-features/preview-src/shared/vsCodeTheme.ts
 * (theme: 'base' + CSS-resolved themeVariables).
 */

/** Static light fallbacks when DOM is unavailable (worker). */
const LIGHT_FALLBACK: Record<string, string> = {
  background: '#ffffff',
  textColor: '#1e1e1e',
  lineColor: '#cccccc',
  arrowheadColor: '#cccccc',
  primaryColor: '#f3f3f3',
  primaryTextColor: '#1e1e1e',
  primaryBorderColor: '#cccccc',
  mainBkg: '#f3f3f3',
  nodeBorder: '#cccccc',
  secondaryColor: '#ffffff',
  secondaryTextColor: '#1e1e1e',
  secondaryBorderColor: '#c8c8c8',
  tertiaryColor: '#f8f8f8',
  tertiaryTextColor: '#1e1e1e',
  tertiaryBorderColor: '#e5e5e5',
  clusterBkg: '#f8f8f8',
  clusterBorder: '#e5e5e5',
  compositeBackground: '#ffffff',
  compositeTitleBackground: '#f3f3f3',
  titleColor: '#1e1e1e',
  edgeLabelBackground: '#ffffff',
  noteBkgColor: '#f8f8f8',
  noteTextColor: '#1e1e1e',
  noteBorderColor: '#e5e5e5',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
  fontSize: '13px',
};

/** Static dark fallbacks when DOM is unavailable (worker). */
const DARK_FALLBACK: Record<string, string> = {
  background: '#1e1e1e',
  textColor: '#cccccc',
  lineColor: '#858585',
  arrowheadColor: '#858585',
  primaryColor: '#252526',
  primaryTextColor: '#cccccc',
  primaryBorderColor: '#858585',
  mainBkg: '#252526',
  nodeBorder: '#858585',
  secondaryColor: '#3c3c3c',
  secondaryTextColor: '#cccccc',
  secondaryBorderColor: '#454545',
  tertiaryColor: '#2a2d2e',
  tertiaryTextColor: '#cccccc',
  tertiaryBorderColor: '#454545',
  clusterBkg: '#2a2d2e',
  clusterBorder: '#454545',
  compositeBackground: '#1e1e1e',
  compositeTitleBackground: '#252526',
  titleColor: '#cccccc',
  edgeLabelBackground: '#1e1e1e',
  noteBkgColor: '#2a2d2e',
  noteTextColor: '#cccccc',
  noteBorderColor: '#454545',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
  fontSize: '13px',
};

/**
 * VS Code vsCodeTheme.ts variable → CSS custom property fallbacks (in priority order).
 * Do NOT use --wb-foreground for lineColor — that makes connectors look thick/black.
 */
const THEME_VAR_MAP: Record<string, string[]> = {
  background: ['--wb-editor-background', '--color-bg'],
  textColor: ['--wb-charts-foreground', '--md-foreground', '--wb-editor-foreground'],
  lineColor: ['--wb-chart-line', '--wb-charts-foreground', '--wb-editor-foreground'],
  arrowheadColor: ['--wb-chart-line', '--wb-charts-foreground', '--wb-editor-foreground'],
  primaryColor: ['--wb-editor-widget-background'],
  primaryTextColor: ['--wb-charts-foreground', '--md-foreground', '--wb-editor-foreground'],
  primaryBorderColor: ['--wb-chart-line', '--wb-editor-widget-border', '--wb-focus-border'],
  mainBkg: ['--wb-editor-widget-background'],
  nodeBorder: ['--wb-chart-line', '--wb-editor-widget-border', '--wb-focus-border'],
  secondaryColor: ['--wb-input-background', '--wb-editor-widget-background'],
  secondaryTextColor: ['--wb-input-foreground', '--wb-foreground'],
  secondaryBorderColor: ['--wb-input-border', '--wb-editor-widget-border'],
  tertiaryColor: ['--wb-text-blockquote-background', '--wb-input-background'],
  tertiaryTextColor: ['--wb-foreground'],
  tertiaryBorderColor: ['--wb-text-blockquote-border', '--wb-editor-widget-border'],
  clusterBkg: ['--wb-text-blockquote-background', '--wb-input-background'],
  clusterBorder: ['--wb-text-blockquote-border', '--wb-editor-widget-border'],
  compositeBackground: ['--wb-editor-background', '--color-bg'],
  compositeTitleBackground: ['--wb-editor-widget-background'],
  titleColor: ['--wb-charts-foreground', '--md-foreground', '--wb-editor-foreground'],
  edgeLabelBackground: ['--wb-editor-background', '--color-bg'],
  noteBkgColor: ['--wb-text-blockquote-background', '--wb-editor-widget-background'],
  noteTextColor: ['--wb-foreground'],
  noteBorderColor: ['--wb-text-blockquote-border', '--wb-editor-widget-border'],
};

function rgbStringToHex(value: string): string | undefined {
  const match = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (!match) return undefined;
  const r = parseInt(match[1], 10);
  const g = parseInt(match[2], 10);
  const b = parseInt(match[3], 10);
  const hex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function readCssVar(name: string): string {
  if (typeof document === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function resolveCssColor(cssValue: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const probe = document.createElement('span');
  probe.style.display = 'none';
  probe.style.color = cssValue;
  document.body.appendChild(probe);
  try {
    return rgbStringToHex(getComputedStyle(probe).color);
  } finally {
    probe.remove();
  }
}

function pickColor(varNames: string[], fallback: string): string {
  for (const name of varNames) {
    if (!readCssVar(name)) continue;
    const hex = resolveCssColor(`var(${name})`);
    if (hex) return hex;
  }
  return fallback;
}

/**
 * Static theme variables — no DOM/CSS reads. Guarantees identical SVG in dev and release.
 */
export function computeStaticMermaidThemeVariables(
  isDark: boolean,
): Record<string, string | boolean> {
  const fallback = isDark ? DARK_FALLBACK : LIGHT_FALLBACK;
  return { darkMode: isDark, ...fallback };
}

/**
 * Build Mermaid themeVariables matching VS Code/Cursor markdown preview.
 * Reads live CSS variables in the browser; uses static fallbacks in workers.
 */
export function computeVsCodeMermaidThemeVariables(
  isDark: boolean,
): Record<string, string | boolean> {
  const fallback = isDark ? DARK_FALLBACK : LIGHT_FALLBACK;
  const variables: Record<string, string | boolean> = { darkMode: isDark };

  for (const [key, varNames] of Object.entries(THEME_VAR_MAP)) {
    variables[key] = pickColor(varNames, fallback[key] ?? '');
  }

  const fontFamily =
    readCssVar('--md-font-family') || readCssVar('--font-latin') || fallback.fontFamily;
  if (fontFamily) variables.fontFamily = fontFamily;

  const fontSize = readCssVar('--md-mermaid-font-size') || fallback.fontSize;
  if (fontSize) variables.fontSize = fontSize;

  return variables;
}
