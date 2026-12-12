/** Template insert commands for the command palette / menus. */
export const templateCommands: Record<
  string,
  { label: string; template: string; cursorOffset: number; kind?: 'insert' | 'toggleStrong' | 'toggleEmphasis' | 'toggleCode' }
> = {
  'heading-1': { label: 'Heading 1', template: '# ', cursorOffset: 2 },
  'heading-2': { label: 'Heading 2', template: '## ', cursorOffset: 3 },
  'heading-3': { label: 'Heading 3', template: '### ', cursorOffset: 4 },
  bold: { label: 'Bold', template: '', cursorOffset: 0, kind: 'toggleStrong' },
  italic: { label: 'Italic', template: '', cursorOffset: 0, kind: 'toggleEmphasis' },
  'inline-code': { label: 'Inline Code', template: '', cursorOffset: 0, kind: 'toggleCode' },
  'code-block': { label: 'Code Block', template: '```\n\n```', cursorOffset: 4 },
  formula: { label: 'Formula', template: '$$\n\n$$', cursorOffset: 3 },
  mermaid: { label: 'Mermaid Diagram', template: '```mermaid\n\n```', cursorOffset: 10 },
  table: {
    label: 'Table',
    template: '| Col 1 | Col 2 |\n| --- | --- |\n|  |  |',
    cursorOffset: 2,
  },
  divider: { label: 'Divider', template: '\n---\n', cursorOffset: 5 },
};
