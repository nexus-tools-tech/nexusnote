import type { ThemeTokens } from './tokens';
import type { WorkbenchTheme, DocumentAccentTheme } from './workbench-tokens';

/**
 * Generate CSS custom properties string from theme tokens.
 * Applied to :root or a specific selector to enable runtime theme switching.
 */
export function generateCssVars(theme: ThemeTokens): string {
  const vars = [
    `--font-cjk: ${theme.font.cjk}`,
    `--font-latin: ${theme.font.latin}`,
    `--font-mono: ${theme.font.mono}`,
    `--scale-h1: ${theme.scale.h1}`,
    `--scale-h2: ${theme.scale.h2}`,
    `--scale-h3: ${theme.scale.h3}`,
    `--scale-body: ${theme.scale.body}px`,
    `--line-height: ${theme.scale.lineHeight}`,
    `--paragraph-spacing: ${theme.layout.paragraphSpacing}`,
    `--cjk-punctuation-kerning: ${theme.cjk.punctuationKerning ? 'auto' : 'none'}`,
    `--cjk-latin-spacing: ${theme.cjk.latinSpacing ? '0.25em' : '0'}`,
  ];

  return `:root {\n  ${vars.join(';\n  ')};\n}`;
}

/**
 * Inject theme CSS variables into the document root.
 * Removes any previously injected theme style element.
 */
export function injectTheme(theme: ThemeTokens): void {
  const styleId = 'nexus-note-theme-vars';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;

  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = generateCssVars(theme);
}

/**
 * Generate workbench CSS custom properties (--wb-*) from a workbench theme.
 * These control the shell chrome: title bar, sidebar, activity bar, status bar, tabs.
 * Also generates --syntax-* and --color-* derived overrides to replace [data-theme-dark] blocks.
 */
export function generateWorkbenchCss(
  theme: WorkbenchTheme,
  docAccent: DocumentAccentTheme,
): string {
  const wb = theme.workbench;
  const syn = theme.syntax;
  const dd = theme.documentDerived;
  const md = theme.markdownPreview;
  const isDark = theme.colorScheme === 'dark';
  const lineNumberFg = isDark ? '#858585' : '#237893';
  const lineNumberActiveFg = isDark ? '#c6c6c6' : '#0b216f';
  const vars = [
    // Workbench shell
    `--wb-background: ${wb.background}`,
    `--wb-foreground: ${wb.foreground}`,
    `--wb-border: ${wb.border}`,

    // Activity Bar
    `--wb-activitybar-background: ${wb.activityBarBackground}`,
    `--wb-activitybar-foreground: ${wb.activityBarForeground}`,
    `--wb-activitybar-active-border: ${wb.activityBarActiveBorder}`,

    // Sidebar
    `--wb-sidebar-background: ${wb.sideBarBackground}`,
    `--wb-sidebar-foreground: ${wb.sideBarForeground}`,

    // Editor
    `--wb-editor-background: ${wb.editorBackground}`,
    `--wb-editor-foreground: ${wb.editorForeground}`,
    `--wb-line-number-foreground: ${lineNumberFg}`,
    `--wb-line-number-active-foreground: ${lineNumberActiveFg}`,

    // Tabs
    `--wb-tab-strip-background: ${wb.tabStripBackground}`,
    `--wb-tab-active-background: ${wb.tabActiveBackground}`,
    `--wb-tab-inactive-background: ${wb.tabInactiveBackground}`,
    `--wb-tab-active-foreground: ${wb.tabActiveForeground}`,
    `--wb-tab-inactive-foreground: ${wb.tabInactiveForeground}`,
    `--wb-tab-active-border: ${wb.tabActiveBorder}`,

    // Status Bar
    `--wb-statusbar-background: ${wb.statusBarBackground}`,
    `--wb-statusbar-foreground: ${wb.statusBarForeground}`,

    // Title Bar
    `--wb-titlebar-background: ${wb.titleBarBackground}`,
    `--wb-titlebar-foreground: ${wb.titleBarForeground}`,

    // Inputs
    `--wb-input-background: ${wb.inputBackground}`,
    `--wb-input-foreground: ${wb.inputForeground}`,
    `--wb-input-border: ${wb.inputBorder}`,

    // Lists
    `--wb-list-hover-background: ${wb.listHoverBackground}`,
    `--wb-list-active-selection-background: ${wb.listActiveSelectionBackground}`,

    // Accent
    `--wb-accent: ${wb.accent}`,
    `--wb-accent-hover: ${wb.accentHover}`,

    // Scrollbar
    `--wb-scrollbar-background: ${wb.scrollbarBackground}`,
    `--wb-scrollbar-thumb: ${wb.scrollbarThumb}`,
    `--wb-scrollbar-thumb-hover: ${wb.scrollbarThumbHover}`,

    // Panel / focus / menu / chat / error
    `--wb-panel-background: ${wb.panelBackground}`,
    `--wb-panel-border: ${wb.panelBorder}`,
    `--wb-focus-border: ${wb.focusBorder}`,
    `--wb-statusbar-item-hover: ${wb.statusBarItemHoverBackground}`,
    `--wb-menu-background: ${wb.menuBackground}`,
    `--wb-chat-user-background: ${wb.chatUserBackground}`,
    `--wb-chat-code-background: ${wb.chatCodeBackground}`,
    `--wb-chat-code-border: ${wb.chatCodeBorder}`,
    `--wb-error-background: ${wb.errorBackground}`,
    `--wb-error-foreground: ${wb.errorForeground}`,
    `--wb-error-border: ${wb.errorBorder}`,

    // Chart / widget (Mermaid themeVariables — mirrors --vscode-chart-* / editorWidget)
    `--wb-editor-widget-background: ${wb.editorWidgetBackground}`,
    `--wb-editor-widget-border: ${wb.editorWidgetBorder}`,
    `--wb-text-blockquote-background: ${wb.textBlockQuoteBackground}`,
    `--wb-text-blockquote-border: ${wb.textBlockQuoteBorder}`,
    `--wb-chart-line: ${wb.chartLine}`,
    `--wb-charts-foreground: ${wb.chartsForeground}`,

    // ── Syntax highlighting tokens ────────────────────────────────

    // CM6 basic syntax
    `--syntax-comment: ${syn.comment}`,
    `--syntax-keyword: ${syn.keyword}`,
    `--syntax-string: ${syn.string}`,
    `--syntax-number: ${syn.number}`,
    `--syntax-type: ${syn.type}`,
    `--syntax-operator: ${syn.operator}`,
    `--syntax-property: ${syn.property}`,
    `--syntax-bracket: ${syn.bracket}`,

    // Code widget tokens
    `--syntax-code-keyword: ${syn.codeKeyword}`,
    `--syntax-code-string: ${syn.codeString}`,
    `--syntax-code-number: ${syn.codeNumber}`,
    `--syntax-code-property: ${syn.codeProperty}`,
    `--syntax-code-comment: ${syn.codeComment}`,
    `--syntax-code-operator: ${syn.codeOperator}`,
    `--syntax-code-function: ${syn.codeFunction}`,
    `--syntax-code-tag: ${syn.codeTag}`,
    `--syntax-code-attribute-name: ${syn.codeAttributeName}`,
    `--syntax-code-attribute-value: ${syn.codeAttributeValue}`,
    `--syntax-code-meta: ${syn.codeMeta}`,

    // Code block decorations
    `--syntax-diff-add-bg: ${syn.diffAddBg}`,
    `--syntax-diff-add-border: ${syn.diffAddBorder}`,
    `--syntax-diff-del-bg: ${syn.diffDelBg}`,
    `--syntax-diff-del-border: ${syn.diffDelBorder}`,
    `--syntax-diff-hunk-bg: ${syn.diffHunkBg}`,
    `--syntax-diff-hunk-border: ${syn.diffHunkBorder}`,
    `--syntax-highlight-bg: ${syn.highlightBg}`,
    `--syntax-highlight-border: ${syn.highlightBorder}`,

    // Table cell
    `--syntax-table-cell-active-bg: ${syn.tableCellActiveBg}`,

    // ── Document derived colors ───────────────────────────────────
    // (formerly :root[data-theme-dark="true"] overrides)
    `--color-bg: ${dd.bg}`,
    `--color-fg: ${dd.fg}`,
    `--color-accent: ${dd.accent}`,
    `--color-accent-hover: ${dd.accentHover}`,
    `--color-code-bg: ${dd.codeBg}`,
    `--color-code-fg: ${dd.codeFg}`,
    `--color-selection: ${dd.selection}`,
    `--color-sidebar-bg: ${dd.sidebarBg}`,
    `--color-sidebar-fg: ${dd.sidebarFg}`,
    `--color-border: ${dd.border}`,
    `--color-blockquote: ${dd.blockquote}`,
    `--color-blockquote-border: ${dd.blockquoteBorder}`,
    `--color-table-border: ${dd.tableBorder}`,
    `--color-table-stripe: ${dd.tableStripe}`,
    `--color-table-header: ${dd.tableHeader}`,
    `--color-heading-fg: ${dd.headingFg}`,
    `--color-math-bg: ${dd.mathBg}`,

    // ── Markdown preview tokens (--md-*) ──────────────────────────
    `--md-font-family: var(--font-cjk, ${md.fontFamily})`,
    `--md-font-family-mono: var(--font-mono, ${md.fontFamilyMono})`,
    `--md-font-size: ${md.fontSize}`,
    `--md-mermaid-font-size: 13px`,
    `--md-font-size-code: calc(${md.fontSize} * 0.85)`,
    `--md-font-size-small: calc(${md.fontSize} * 0.875)`,
    `--md-font-size-compact: calc(${md.fontSize} * 12 / 14)`,
    `--md-font-size-ui: calc(${md.fontSize} * 11 / 14)`,
    `--md-font-size-micro: calc(${md.fontSize} * 10 / 14)`,
    `--md-font-size-badge: calc(${md.fontSize} * 9 / 14)`,
    `--md-line-height: 22px`,
    `--md-max-width: ${md.maxWidth}`,
    `--md-foreground: ${md.foreground}`,
    `--md-link: ${md.link}`,
    `--md-link-hover: ${md.linkHover}`,
    `--md-code-bg: ${md.codeBackground}`,
    `--md-code-fg: ${md.codeForeground}`,
    `--md-code-block-bg: ${md.codeBlockBackground}`,
    `--md-code-block-padding: 16px`,
    `--md-border: ${md.border}`,
    `--md-table-header-bg: ${md.tableHeaderBg}`,
    `--md-blockquote-border: ${md.blockquoteBorder}`,
    `--md-heading-border: ${md.headingBorder}`,
    `--md-block-margin: ${md.blockMargin}`,
    `--md-heading-margin-top: ${md.headingMarginTop}`,
    `--md-heading-margin-bottom: ${md.headingMarginBottom}`,
    `--md-h1-scale: ${md.h1Scale}`,
    `--md-h2-scale: ${md.h2Scale}`,
    `--md-h3-scale: ${md.h3Scale}`,
    `--md-h4-scale: ${md.h4Scale}`,
    `--md-h5-scale: ${md.h5Scale}`,
    `--md-h6-scale: ${md.h6Scale}`,

    // Legacy scale aliases (editor-preview.css backward compat)
    `--scale-body: ${md.fontSize}`,
    `--line-height: ${md.lineHeight}`,
    `--paragraph-spacing: ${md.blockMargin}`,
    `--layout-max-width: ${md.maxWidth}`,

    // ── Document accent — shell chrome only (not markdown preview links) ──
    `--wb-doc-accent: ${docAccent.accent}`,
    `--wb-doc-accent-hover: ${docAccent.accentHover}`,
    `--wb-doc-selection: ${docAccent.selection}`,
  ];

  return `:root {\n  color-scheme: ${theme.colorScheme};\n  ${vars.join(';\n  ')};\n}`;
}

/**
 * Inject workbench CSS variables into the document root.
 * Uses a separate style element from the document theme.
 */
export function injectWorkbenchTheme(theme: WorkbenchTheme, docAccent: DocumentAccentTheme): void {
  const styleId = 'nexus-note-workbench-vars';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;

  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = generateWorkbenchCss(theme, docAccent);
}
