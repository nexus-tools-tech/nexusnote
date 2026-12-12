/**
 * Shared CodeMirror 6 chrome theme — VS Code Dark+/Light aligned.
 *
 * Uses --wb-* CSS variables injected by injectWorkbenchTheme().
 * Apply to every EditorView (markdown, plain text, etc.).
 */

import { EditorView } from '@codemirror/view';

export const cmChromeTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'var(--wb-editor-background, var(--color-bg, #1e1e1e))',
      color: 'var(--wb-editor-foreground, var(--color-fg, #d4d4d4))',
    },
    '.cm-scroller': {
      fontFamily: 'var(--font-mono, Consolas, "Courier New", monospace)',
      lineHeight: 'var(--line-height, 1.5)',
      scrollbarColor:
        'var(--wb-scrollbar-thumb, #424242) var(--wb-scrollbar-background, #1e1e1e)',
    },
    '.cm-content': {
      caretColor: 'var(--wb-doc-accent, var(--md-link, #3794ff))',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--wb-doc-accent, var(--md-link, #3794ff))',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'var(--color-selection, #264f78) !important',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--wb-editor-background, var(--color-bg, #1e1e1e)) !important',
      color: 'var(--wb-line-number-foreground, #858585)',
      borderRight: '1px solid var(--wb-border, #3c3c3c)',
      fontFamily: 'var(--font-mono, Consolas, "Courier New", monospace)',
    },
    '.cm-gutterElement': {
      padding: '0 8px 0 4px',
      minWidth: '2.5em',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: 'var(--wb-line-number-active-foreground, #c6c6c6)',
    },
    '.cm-activeLine': {
      backgroundColor: 'color-mix(in srgb, var(--wb-accent, #007acc) 8%, transparent)',
    },
    '.cm-foldGutter': {
      color: 'var(--wb-line-number-foreground, #858585)',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: 'var(--wb-input-background, #3c3c3c)',
      border: '1px solid var(--wb-border, #3c3c3c)',
      color: 'var(--wb-sidebar-foreground, #858585)',
    },
    '.cm-ghostText': {
      opacity: '0.45',
      pointerEvents: 'none',
      whiteSpace: 'pre-wrap',
      color: 'var(--wb-editor-foreground, var(--color-fg, #d4d4d4))',
    },
    '.cm-ghostText-pending': {
      opacity: '0.35',
      fontStyle: 'italic',
    },
    '.cm-aiDiffDel': {
      backgroundColor: 'color-mix(in srgb, #f14c4c 22%, transparent)',
      textDecoration: 'line-through',
      textDecorationColor: 'color-mix(in srgb, #f14c4c 70%, transparent)',
    },
    '.cm-aiDiffAdd': {
      backgroundColor: 'color-mix(in srgb, #3fa266 22%, transparent)',
      whiteSpace: 'pre-wrap',
      pointerEvents: 'none',
    },
    '.cm-aiDiffAdd-pending': {
      opacity: '0.55',
      fontStyle: 'italic',
    },
  },
  { dark: false },
);
