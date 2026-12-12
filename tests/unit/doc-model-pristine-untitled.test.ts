import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  isPristineUntitledTab,
  docUi,
  createTab,
  ensureInitialized,
  openDocument,
  closeAllWorkspaceTabs,
  getTabs,
} from '../../apps/desktop/src/lib/stores/doc-model.svelte';

vi.mock('@nexus-note/handlers/markdown', () => ({}));
vi.mock('@nexus-note/handlers', () => ({
  isEditorHandle: () => false,
  wireEditorHandles: vi.fn(),
  wireMarkdownDesktopBridge: vi.fn(),
}));

vi.mock('@nexus-note/ipc', () => ({
  invoke: vi.fn().mockImplementation((cmd: string, args?: Record<string, unknown>) => {
    if (cmd === 'open_document') {
      const p = (args?.path as string) || 'C:\\notes\\doc.md';
      return Promise.resolve({
        path: p,
        kind: { family: 'text', subtype: 'markdown' },
        hash: 'hash-123',
        content: '# Title\n\nContent',
        totalSize: 20,
        loadedBytes: 20,
        isLarge: false,
      });
    }
    return Promise.resolve(null);
  }),
}));

vi.mock('../../apps/desktop/src/lib/stores/file-system.svelte', () => ({
  getCurrentWorkspace: vi.fn().mockReturnValue(null),
  isSearchIndexReady: vi.fn().mockReturnValue(false),
  getPendingOpenPath: vi.fn().mockReturnValue(null),
  clearPendingOpenPath: vi.fn(),
  inferWorkspaceFromOpenTabs: vi.fn().mockResolvedValue(undefined),
}));

describe('isPristineUntitledTab', () => {
  it('returns true for untouched untitled tab', () => {
    expect(
      isPristineUntitledTab({
        id: 't1',
        path: null,
        dirty: false,
        text: '',
        baseHash: '',
        fileName: 'Untitled',
        kind: { family: 'text', subtype: 'markdown' },
        editable: true,
        contentLoaded: true,
      }),
    ).toBe(true);

    expect(
      isPristineUntitledTab({
        id: 't1',
        path: null,
        dirty: false,
        text: '   \n  ',
        baseHash: '',
        fileName: 'Untitled',
        kind: { family: 'text', subtype: 'markdown' },
        editable: true,
        contentLoaded: true,
      }),
    ).toBe(true);
  });

  it('returns false when tab has a file path', () => {
    expect(
      isPristineUntitledTab({
        id: 't1',
        path: 'C:\\notes\\doc.md',
        dirty: false,
        text: '',
        baseHash: '',
        fileName: 'doc.md',
        kind: { family: 'text', subtype: 'markdown' },
        editable: true,
        contentLoaded: true,
      }),
    ).toBe(false);
  });

  it('returns false when tab is dirty or has content', () => {
    expect(
      isPristineUntitledTab({
        id: 't1',
        path: null,
        dirty: true,
        text: '',
        baseHash: '',
        fileName: 'Untitled',
        kind: { family: 'text', subtype: 'markdown' },
        editable: true,
        contentLoaded: true,
      }),
    ).toBe(false);

    expect(
      isPristineUntitledTab({
        id: 't1',
        path: null,
        dirty: false,
        text: 'User notes',
        baseHash: '',
        fileName: 'Untitled',
        kind: { family: 'text', subtype: 'markdown' },
        editable: true,
        contentLoaded: true,
      }),
    ).toBe(false);
  });

  it('returns false for null or undefined', () => {
    expect(isPristineUntitledTab(null)).toBe(false);
    expect(isPristineUntitledTab(undefined)).toBe(false);
  });
});

describe('openDocument with pristine untitled tab', () => {
  beforeEach(() => {
    closeAllWorkspaceTabs();
  });

  it('replaces pristine untitled tab when opening a file (no duplicate untitled tab)', async () => {
    // Simulate initial state with a pristine untitled tab
    createTab(null);
    expect(docUi.tabs.length).toBe(1);
    expect(docUi.tabs[0].path).toBeNull();

    // Now open a real file
    await openDocument('C:\\notes\\my-article.md');

    // The pristine untitled tab should have been replaced, leaving ONLY the opened file
    expect(docUi.tabs.length).toBe(1);
    expect(docUi.tabs[0].path).toBe('C:\\notes\\my-article.md');
    expect(docUi.tabs[0].fileName).toBe('my-article.md');
  });

  it('preserves untitled tab if user has entered content', async () => {
    // Simulate initial state with an edited untitled tab
    const tabId = createTab(null);
    const tab = docUi.tabs.find((t) => t.id === tabId);
    if (tab) {
      tab.text = 'Important unwritten thoughts';
      tab.dirty = true;
    }

    // Now open a real file
    await openDocument('C:\\notes\\my-article.md');

    // Both the edited untitled tab and the opened file should exist
    expect(docUi.tabs.length).toBe(2);
    expect(docUi.tabs.some((t) => t.path === null && t.text.includes('Important'))).toBe(true);
    expect(docUi.tabs.some((t) => t.path === 'C:\\notes\\my-article.md')).toBe(true);
  });

  it('opens files of other formats (txt, pdf, png) without creating untitled tab', async () => {
    // Open a text file
    await openDocument('C:\\notes\\notes.txt');
    expect(docUi.tabs.length).toBe(1);
    expect(docUi.tabs[0].path).toBe('C:\\notes\\notes.txt');

    // Open a PDF file as second tab
    await openDocument('C:\\notes\\manual.pdf');
    expect(docUi.tabs.length).toBe(2);
    expect(docUi.tabs.some((t) => t.path === 'C:\\notes\\manual.pdf')).toBe(true);
    expect(docUi.tabs.some((t) => t.path === null)).toBe(false);
  });
});
