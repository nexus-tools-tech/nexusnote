import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  docUi,
  saveDocument,
  hasMoreContent,
  loadAllRemainingContent,
  cacheDocumentPayload,
} from '../../apps/desktop/src/lib/stores/doc-model.svelte';

vi.mock('@nexus-note/handlers/markdown', () => ({}));
vi.mock('@nexus-note/handlers', () => ({
  isEditorHandle: () => false,
  wireEditorHandles: vi.fn(),
  wireMarkdownDesktopBridge: vi.fn(),
}));

const mockInvoke = vi.fn();
vi.mock('@nexus-note/ipc', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('../../apps/desktop/src/lib/stores/file-system.svelte', () => ({
  getCurrentWorkspace: vi.fn().mockReturnValue(null),
  isSearchIndexReady: vi.fn().mockReturnValue(false),
  getPendingOpenPath: vi.fn().mockReturnValue(null),
  clearPendingOpenPath: vi.fn(),
  inferWorkspaceFromOpenTabs: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../apps/desktop/src/lib/stores/ui.svelte', () => ({
  showUserError: vi.fn(),
  showUserSuccess: vi.fn(),
}));

describe('saveDocument with partial content', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads remaining chunks automatically and saves successfully', async () => {
    const testPath = 'C:\\notes\\large.md';
    cacheDocumentPayload(testPath, {
      path: testPath,
      kind: { family: 'text', subtype: 'markdown' },
      hash: 'orig-hash',
      totalSize: 200,
      loadedBytes: 100,
      isLargeFile: true,
      mtime: 12345,
    });

    docUi.tabs = [
      {
        id: 'tab-large',
        path: testPath,
        fileName: 'large.md',
        kind: { family: 'text', subtype: 'markdown' },
        editable: true,
        dirty: true,
        baseHash: 'orig-hash',
        text: 'a'.repeat(100),
        loadedByteOffset: 100,
        contentLoaded: true,
      },
    ];
    docUi.activeTabId = 'tab-large';

    expect(hasMoreContent(testPath, docUi.tabs[0])).toBe(true);

    mockInvoke.mockImplementation((cmd: string, args: Record<string, unknown>) => {
      if (cmd === 'read_document_chunk') {
        return Promise.resolve({
          content: 'b'.repeat(100),
          bytesRead: 100,
        });
      }
      if (cmd === 'save_document') {
        return Promise.resolve({
          ok: true,
          newHash: 'saved-hash',
        });
      }
      return Promise.resolve(null);
    });

    const result = await saveDocument();
    expect(result.ok).toBe(true);
    expect(result.newHash).toBe('saved-hash');

    const finalTab = docUi.tabs.find((t) => t.id === 'tab-large');
    expect(finalTab?.text?.length).toBe(200);
    expect(finalTab?.loadedByteOffset).toBeUndefined();
    expect(hasMoreContent(testPath, finalTab ?? null)).toBe(false);
  });
});
