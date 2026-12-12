/**
 * Workbench token interface — VS Code-aligned UI chrome theming.
 *
 * These tokens control the shell (title bar, activity bar, sidebar, status bar, tabs)
 * and are separate from document preview colors (ThemeTokens).
 *
 * Injected as CSS custom properties (--wb-*) at runtime.
 */

/** Color scheme mode. */
export type ColorScheme = 'light' | 'dark' | 'system';

/** Document preview accent variant. */
export type DocumentAccent = 'default' | 'warm' | 'nord' | 'solarized';

/** Individual workbench color tokens. */
export interface WorkbenchColors {
  /** Main workbench background. */
  background: string;
  /** Default text color. */
  foreground: string;
  /** Border color for panels, inputs, dividers. */
  border: string;

  /** Activity bar (leftmost icon rail). */
  activityBarBackground: string;
  activityBarForeground: string;
  activityBarActiveBorder: string;

  /** Primary sidebar (file tree, outline). */
  sideBarBackground: string;
  sideBarForeground: string;

  /** Editor area background and text. */
  editorBackground: string;
  editorForeground: string;

  /** Tab bar. */
  /** Tab strip background (editorGroupHeader.tabsBackground). */
  tabStripBackground: string;
  tabActiveBackground: string;
  tabInactiveBackground: string;
  tabActiveForeground: string;
  tabInactiveForeground: string;
  tabActiveBorder: string;

  /** Status bar (bottom). */
  statusBarBackground: string;
  statusBarForeground: string;

  /** Title bar (top, menu bar). */
  titleBarBackground: string;
  titleBarForeground: string;

  /** Input fields (search, command palette). */
  inputBackground: string;
  inputForeground: string;
  inputBorder: string;

  /** List/tree hover and selection. */
  listHoverBackground: string;
  listActiveSelectionBackground: string;

  /** Accent color for active elements. */
  accent: string;
  accentHover: string;

  /** Scrollbar. */
  scrollbarBackground: string;
  scrollbarThumb: string;
  scrollbarThumbHover: string;

  /** Right panel / auxiliary surface. */
  panelBackground: string;
  panelBorder: string;

  /** Focus ring, panel sash. */
  focusBorder: string;

  /** Status bar item hover. */
  statusBarItemHoverBackground: string;

  /** Dropdown / context menu background. */
  menuBackground: string;

  /** AI chat user query chip. */
  chatUserBackground: string;

  /** AI chat inline code in markdown. */
  chatCodeBackground: string;
  chatCodeBorder: string;

  /** Error banner (chat, alerts). */
  errorBackground: string;
  errorForeground: string;
  errorBorder: string;

  /** VS Code chart / widget tokens — used by Mermaid themeVariables. */
  editorWidgetBackground: string;
  editorWidgetBorder: string;
  textBlockQuoteBackground: string;
  textBlockQuoteBorder: string;
  chartLine: string;
  chartsForeground: string;
}

/** Syntax highlighting colors for CM6 editor tokens. */
export interface SyntaxColors {
  // ── CM6 basic syntax tokens (used in editor gutter/source mode) ──
  comment: string;
  keyword: string;
  string: string;
  number: string;
  type: string;
  operator: string;
  property: string;
  bracket: string;

  // ── Code widget tokens (used inside rendered code blocks) ──────
  codeKeyword: string;
  codeString: string;
  codeNumber: string;
  codeProperty: string;
  codeComment: string;
  codeOperator: string;
  codeFunction: string;
  codeTag: string;
  codeAttributeName: string;
  codeAttributeValue: string;
  codeMeta: string;

  // ── Code block decorations ─────────────────────────────────────
  diffAddBg: string;
  diffAddBorder: string;
  diffDelBg: string;
  diffDelBorder: string;
  diffHunkBg: string;
  diffHunkBorder: string;
  highlightBg: string;
  highlightBorder: string;

  // ── Table cell active highlight ────────────────────────────────
  tableCellActiveBg: string;
}

/** VS Code-aligned markdown preview tokens (injected as --md-*). */
export interface MarkdownPreviewTokens {
  fontFamily: string;
  fontFamilyMono: string;
  fontSize: string;
  lineHeight: number;
  maxWidth: string;
  foreground: string;
  link: string;
  linkHover: string;
  codeBackground: string;
  codeForeground: string;
  codeBlockBackground: string;
  border: string;
  tableHeaderBg: string;
  blockquoteBorder: string;
  headingBorder: string;
  blockMargin: string;
  headingMarginTop: string;
  headingMarginBottom: string;
  h1Scale: number;
  h2Scale: number;
  h3Scale: number;
  h4Scale: number;
  h5Scale: number;
  h6Scale: number;
}

/** Document preview derived colors (depend on color scheme, not in ThemeTokens). */
export interface DocumentDerivedColors {
  /** Preview area background (maps to --color-bg). */
  bg: string;
  /** Preview area foreground (maps to --color-fg). */
  fg: string;
  /** Preview accent (maps to --color-accent). */
  accent: string;
  accentHover: string;
  /** Code block background. */
  codeBg: string;
  /** Inline code / code block foreground. */
  codeFg: string;
  /** Selection highlight. */
  selection: string;
  /** Sidebar background (code block header, etc.). */
  sidebarBg: string;
  /** Sidebar foreground (editor chrome breadcrumb, fold placeholder, etc.). */
  sidebarFg: string;
  /** Borders in the preview area. */
  border: string;
  blockquote: string;
  blockquoteBorder: string;
  tableBorder: string;
  tableStripe: string;
  tableHeader: string;
  headingFg: string;
  /** KaTeX/math widget background. */
  mathBg: string;
}

/** Full workbench theme — chrome + syntax + document accent. */
export interface WorkbenchTheme {
  /** Color scheme identifier. */
  colorScheme: 'light' | 'dark';
  /** Workbench chrome colors. */
  workbench: WorkbenchColors;
  /** Syntax highlighting colors (CM6 editor). */
  syntax: SyntaxColors;
  /** Document preview derived colors (scheme-dependent overrides). */
  documentDerived: DocumentDerivedColors;
  /** VS Code-aligned markdown preview tokens. */
  markdownPreview: MarkdownPreviewTokens;
  /** Document preview accent overrides. */
  documentAccent: {
    /** Accent color applied to links, headings, etc. in the preview area. */
    accent: string;
    accentHover: string;
    /** Selection highlight color. */
    selection: string;
  };
}

/** Document accent variant definitions (applied on top of workbench). */
export interface DocumentAccentTheme {
  id: DocumentAccent;
  name: string;
  /** Override accent colors for the preview area only. */
  accent: string;
  accentHover: string;
  selection: string;
}
