export type { ThemeTokens } from './tokens';
export { BUILTIN_THEMES, DEFAULT_THEME_ID } from './themes';
export { generateCssVars, injectTheme, injectWorkbenchTheme, generateWorkbenchCss } from './css';
export type {
  ColorScheme,
  DocumentAccent,
  WorkbenchColors,
  SyntaxColors,
  DocumentDerivedColors,
  WorkbenchTheme,
  DocumentAccentTheme,
  MarkdownPreviewTokens,
} from './workbench-tokens';
export {
  resolveColorScheme,
  onSystemColorSchemeChange,
  getSystemColorScheme,
} from './color-scheme';
export { vscodeLight, lightDocumentAccents } from './themes/vscode-light';
export { vscodeDark, darkDocumentAccents } from './themes/vscode-dark';
export { ALL_DOCUMENT_ACCENTS, getDocumentAccentTheme } from './themes/document-variants';

/**
 * Print stylesheet content — optimized for CJK typography and A4 printing.
 * Injected into export HTML and editor print mode for consistent output.
 * @see packages/theme/src/print.css for the full source.
 */
export { default as printCss } from './print.css?inline';
export { default as markdownExportCss } from './markdown-export.css?inline';
