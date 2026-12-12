import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  extractDocumentPath,
  handleAppOpenArgs,
} from '../../apps/desktop/src/lib/hooks/startupArgs';

vi.mock('../../apps/desktop/src/lib/stores/file-system.svelte', () => ({
  openWorkspace: vi.fn().mockResolvedValue(true),
  getCurrentWorkspace: vi.fn(),
}));

vi.mock('../../apps/desktop/src/lib/stores/doc-model.svelte', () => ({
  tryOpenDocumentPath: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@nexus-note/host-extension', () => ({
  default: {
    handleDeepLinkArgs: vi.fn().mockResolvedValue(false),
  },
}));

describe('Deep Link and Startup Arguments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not treat nexusnote:// deep links as document paths', () => {
    const nexusNoteUrl = 'nexusnote://login-success?token=eyJhbGciOi...';
    const docPath = 'C:\\docs\\notes.md';

    expect(extractDocumentPath([nexusNoteUrl])).toBeNull();
    expect(extractDocumentPath(['--flag', nexusNoteUrl, docPath])).toBe(docPath);
  });

  it('extracts all supported file formats (markdown, plain text, code, binary)', () => {
    // Markdown
    expect(extractDocumentPath(['C:\\notes\\doc.md'])).toBe('C:\\notes\\doc.md');
    expect(extractDocumentPath(['C:\\notes\\doc.markdown'])).toBe('C:\\notes\\doc.markdown');
    expect(extractDocumentPath(['C:\\notes\\doc.mdx'])).toBe('C:\\notes\\doc.mdx');

    // Plain text & logs
    expect(extractDocumentPath(['C:\\notes\\doc.txt'])).toBe('C:\\notes\\doc.txt');
    expect(extractDocumentPath(['C:\\notes\\doc.text'])).toBe('C:\\notes\\doc.text');
    expect(extractDocumentPath(['C:\\logs\\app.log'])).toBe('C:\\logs\\app.log');
    expect(extractDocumentPath(['C:\\data\\table.csv'])).toBe('C:\\data\\table.csv');
    expect(extractDocumentPath(['C:\\data\\table.tsv'])).toBe('C:\\data\\table.tsv');

    // Code & configs
    expect(extractDocumentPath(['C:\\code\\script.py'])).toBe('C:\\code\\script.py');
    expect(extractDocumentPath(['C:\\code\\main.rs'])).toBe('C:\\code\\main.rs');
    expect(extractDocumentPath(['C:\\code\\index.ts'])).toBe('C:\\code\\index.ts');
    expect(extractDocumentPath(['C:\\code\\config.json'])).toBe('C:\\code\\config.json');
    expect(extractDocumentPath(['C:\\code\\config.yaml'])).toBe('C:\\code\\config.yaml');
    expect(extractDocumentPath(['C:\\code\\settings.ini'])).toBe('C:\\code\\settings.ini');

    // Binaries (PDF, Images)
    expect(extractDocumentPath(['C:\\docs\\manual.pdf'])).toBe('C:\\docs\\manual.pdf');
    expect(extractDocumentPath(['C:\\images\\diagram.png'])).toBe('C:\\images\\diagram.png');
  });

  it('handles uppercase extensions and quoted paths correctly', () => {
    expect(extractDocumentPath(['C:\\NOTES\\README.MD'])).toBe('C:\\NOTES\\README.MD');
    expect(extractDocumentPath(['C:\\NOTES\\INFO.TXT'])).toBe('C:\\NOTES\\INFO.TXT');
    expect(extractDocumentPath(['"C:\\Notes Folder\\my note.md"'])).toBe(
      'C:\\Notes Folder\\my note.md',
    );
    expect(extractDocumentPath(['"C:\\Logs\\debug.log"'])).toBe('C:\\Logs\\debug.log');
  });

  it('skips executable paths and flag arguments', () => {
    const exe = 'C:\\Program Files\\NexusNote\\NexusNote.exe';
    const txt = 'C:\\docs\\todo.txt';
    expect(extractDocumentPath([exe, '--debug', txt])).toBe(txt);
  });

  it('cold start: opens file as a workspace', async () => {
    const { openWorkspace } = await import('../../apps/desktop/src/lib/stores/file-system.svelte');
    const docPath = 'C:\\docs\\hello.md';

    await handleAppOpenArgs([docPath], { reveal: false, isStartup: true });

    expect(openWorkspace).toHaveBeenCalledWith(docPath, 'file');
  });

  it('subsequent open: opens file in existing workspace without destroying tabs', async () => {
    const { openWorkspace, getCurrentWorkspace } = await import(
      '../../apps/desktop/src/lib/stores/file-system.svelte'
    );
    const { tryOpenDocumentPath } = await import(
      '../../apps/desktop/src/lib/stores/doc-model.svelte'
    );

    // Mock an active workspace
    vi.mocked(getCurrentWorkspace).mockReturnValue({
      id: 'ws-current',
      kind: 'folder',
      path: 'C:\\docs',
      label: 'docs',
      rootPath: 'C:\\docs',
    });

    const secondDoc = 'C:\\docs\\another.txt';
    await handleAppOpenArgs([secondDoc], { reveal: false, isStartup: false });

    // Should NOT recreate workspace
    expect(openWorkspace).not.toHaveBeenCalled();
    // Should open tab directly via tryOpenDocumentPath
    expect(tryOpenDocumentPath).toHaveBeenCalledWith(secondDoc);
  });

  it('subsequent open when no workspace exists: initializes file workspace', async () => {
    const { openWorkspace, getCurrentWorkspace } = await import(
      '../../apps/desktop/src/lib/stores/file-system.svelte'
    );

    vi.mocked(getCurrentWorkspace).mockReturnValue(null);

    const docPath = 'C:\\docs\\first.md';
    await handleAppOpenArgs([docPath], { reveal: false, isStartup: false });

    expect(openWorkspace).toHaveBeenCalledWith(docPath, 'file');
  });
});
