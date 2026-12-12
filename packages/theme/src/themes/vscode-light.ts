/**
 * VS Code / Cursor Light workbench theme.
 */

import type { WorkbenchTheme, DocumentAccentTheme } from '../workbench-tokens';

export const vscodeLight: WorkbenchTheme = {
  colorScheme: 'light',
  workbench: {
    background: '#ffffff',
    foreground: '#1e1e1e',
    border: '#e5e5e5',

    activityBarBackground: '#f3f3f3',
    activityBarForeground: '#616161',
    activityBarActiveBorder: '#005fb8',

    sideBarBackground: '#f3f3f3',
    sideBarForeground: '#616161',

    editorBackground: '#ffffff',
    editorForeground: '#1e1e1e',

    tabStripBackground: '#f3f3f3',
    tabActiveBackground: '#ffffff',
    /** Same as strip — VS Code uses one strip color; tabs divided by borders only. */
    tabInactiveBackground: '#f3f3f3',
    tabActiveForeground: '#333333',
    tabInactiveForeground: '#616161',
    tabActiveBorder: '#e5e5e5',

    statusBarBackground: '#f3f3f3',
    statusBarForeground: '#616161',

    titleBarBackground: '#f8f8f8',
    titleBarForeground: '#1e1e1e',

    inputBackground: '#ffffff',
    inputForeground: '#1e1e1e',
    inputBorder: '#e5e5e5',

    listHoverBackground: '#e8e8e8',
    listActiveSelectionBackground: '#e0e0e0',

    accent: '#005fb8',
    accentHover: '#004e9a',

    scrollbarBackground: '#f3f3f3',
    scrollbarThumb: '#c1c1c1',
    scrollbarThumbHover: '#a1a1a1',

    panelBackground: '#ffffff',
    panelBorder: '#e5e5e5',
    focusBorder: '#005fb8',
    statusBarItemHoverBackground: '#e8e8e8',
    menuBackground: '#ffffff',
    chatUserBackground: '#f3f4f6',
    chatCodeBackground: '#f3f4f6',
    chatCodeBorder: '#e5e7eb',
    errorBackground: '#fef2f2',
    errorForeground: '#b91c1c',
    errorBorder: '#fecaca',

    editorWidgetBackground: '#f3f3f3',
    editorWidgetBorder: '#c8c8c8',
    textBlockQuoteBackground: '#f8f8f8',
    textBlockQuoteBorder: '#e5e5e5',
    chartLine: '#cccccc',
    chartsForeground: '#1e1e1e',
  },
  syntax: {
    comment: '#94a3b8',
    keyword: '#7c3aed',
    string: '#059669',
    number: '#d97706',
    type: '#2563eb',
    operator: '#64748b',
    property: '#0891b2',
    bracket: '#94a3b8',

    codeKeyword: '#8250df',
    codeString: '#0a3069',
    codeNumber: '#0550ae',
    codeProperty: '#953800',
    codeComment: '#6e7781',
    codeOperator: '#57606a',
    codeFunction: '#8250df',
    codeTag: '#116329',
    codeAttributeName: '#953800',
    codeAttributeValue: '#0a3069',
    codeMeta: '#8250df',

    diffAddBg: 'rgba(34, 197, 94, 0.12)',
    diffAddBorder: '#22c55e',
    diffDelBg: 'rgba(239, 68, 68, 0.12)',
    diffDelBorder: '#ef4444',
    diffHunkBg: 'rgba(99, 102, 241, 0.08)',
    diffHunkBorder: '#6366f1',
    highlightBg: 'rgba(250, 204, 21, 0.15)',
    highlightBorder: '#facc15',

    tableCellActiveBg: 'rgba(79, 70, 229, 0.08)',
  },
  documentDerived: {
    bg: '#ffffff',
    fg: '#24292f',
    accent: '#0969da',
    accentHover: '#0550ae',
    codeBg: 'rgba(175, 184, 193, 0.2)',
    codeFg: '#24292f',
    selection: '#c6e1ff',
    sidebarBg: '#f6f8fa',
    sidebarFg: '#57606a',
    border: '#d0d7de',
    blockquote: '#57606a',
    blockquoteBorder: '#d0d7de',
    tableBorder: '#d0d7de',
    tableStripe: 'transparent',
    tableHeader: '#f6f8fa',
    headingFg: '#24292f',
    mathBg: '#f6f8fa',
  },
  markdownPreview: {
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontFamilyMono:
      'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
    fontSize: '14px',
    lineHeight: 1.5,
    maxWidth: '980px',
    foreground: '#24292f',
    link: '#0969da',
    linkHover: '#0969da',
    codeBackground: 'rgba(175, 184, 193, 0.2)',
    codeForeground: '#24292f',
    codeBlockBackground: '#f6f8fa',
    border: '#d0d7de',
    tableHeaderBg: '#f6f8fa',
    blockquoteBorder: '#d0d7de',
    headingBorder: '#d0d7de',
    blockMargin: '16px',
    headingMarginTop: '24px',
    headingMarginBottom: '16px',
    h1Scale: 2,
    h2Scale: 1.5,
    h3Scale: 1.25,
    h4Scale: 1,
    h5Scale: 0.875,
    h6Scale: 0.85,
  },
  documentAccent: {
    accent: '#4f46e5',
    accentHover: '#4338ca',
    selection: '#c6e1ff',
  },
};

export const lightDocumentAccents: DocumentAccentTheme[] = [
  {
    id: 'default',
    name: 'Default',
    accent: '#4f46e5',
    accentHover: '#4338ca',
    selection: '#c6e1ff',
  },
  {
    id: 'warm',
    name: 'Warm',
    accent: '#d97706',
    accentHover: '#b45309',
    selection: '#fef3c7',
  },
  {
    id: 'nord',
    name: 'Nord',
    accent: '#5e81ac',
    accentHover: '#4c6a8f',
    selection: '#d8dee9',
  },
  {
    id: 'solarized',
    name: 'Solarized',
    accent: '#268bd2',
    accentHover: '#1d6fab',
    selection: '#eee8d5',
  },
];
