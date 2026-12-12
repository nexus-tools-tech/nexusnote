import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  docUi,
  handleExternalFileChanged,
  getExternalNoticeForPath,
  ignoreExternalNoticeForPath,
  dismissExternalNoticeForPath,
  acceptExternalForPath,
  getWatchedFilesInput,
  type TabState,
} from '../../apps/desktop/src/lib/stores/doc-model.svelte';
import { updateSettings } from '../../apps/desktop/src/lib/stores/settings.svelte';

vi.mock('@nexus-note/handlers/markdown', () => ({}));
vi.mock('@nexus-note/handlers', () => ({
  isEditorHandle: () => false,
  wireEditorHandles: vi.fn(),
  wireMarkdownDesktopBridge: vi.fn(),
  getHandlerMarkdownHandle: () => null,
  getHandlerEditorView: () => null,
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

describe('External change detection and notice management', () => {
  const filePath = 'C:\\test\\notes\\my-note.md';

  beforeEach(() => {
    vi.clearAllMocks();
    dismissExternalNoticeForPath(filePath);
    updateSettings({ externalChangeBehavior: 'ask' });

    docUi.tabs = [
      {
        id: 'tab-1',
        path: filePath,
        fileName: 'my-note.md',
        kind: { family: 'text', subtype: 'markdown' },
        editable: true,
        dirty: false,
        baseHash: 'initial-hash-111',
        text: '# My Note\nOriginal content',
        contentLoaded: true,
      } as TabState,
    ];
    docUi.activeTabId = 'tab-1';
  });

  it('shows modified banner when clean file changes externally under default "ask" policy', async () => {
    await handleExternalFileChanged(filePath, 'external-hash-222', 1700000000);

    const notice = getExternalNoticeForPath(filePath);
    expect(notice).not.toBeNull();
    expect(notice?.kind).toBe('modified');
    expect(notice?.externalHash).toBe('external-hash-222');

    // Document text is preserved until user confirms
    expect(docUi.tabs[0].text).toBe('# My Note\nOriginal content');
    expect(docUi.tabs[0].dirty).toBe(false);
  });

  it('reloads cleanly when externalChangeBehavior is "autoReload"', async () => {
    updateSettings({ externalChangeBehavior: 'autoReload' });
    mockInvoke.mockResolvedValueOnce({
      path: filePath,
      kind: { family: 'text', subtype: 'markdown' },
      hash: 'external-hash-222',
      content: '# My Note\nUpdated by external tool',
      totalSize: 40,
      loadedBytes: 40,
      isLargeFile: false,
      mtime: 1700000000,
    });

    await handleExternalFileChanged(filePath, 'external-hash-222', 1700000000);

    const notice = getExternalNoticeForPath(filePath);
    expect(notice).toBeNull();
    expect(docUi.tabs[0].text).toBe('# My Note\nUpdated by external tool');
    expect(docUi.tabs[0].baseHash).toBe('external-hash-222');
  });

  it('records conflict when dirty file changes externally', async () => {
    docUi.tabs[0].dirty = true;
    docUi.tabs[0].text = '# My Note\nLocal uncommitted edits';

    await handleExternalFileChanged(filePath, 'external-hash-333', 1700000000);

    const notice = getExternalNoticeForPath(filePath);
    expect(notice).not.toBeNull();
    expect(notice?.kind).toBe('conflict');
    expect(notice?.externalHash).toBe('external-hash-333');
    // Content unchanged
    expect(docUi.tabs[0].text).toBe('# My Note\nLocal uncommitted edits');
  });

  it('records deleted notice and prevents auto-overwrite when external file is deleted', async () => {
    await handleExternalFileChanged(filePath, '', 0);

    const notice = getExternalNoticeForPath(filePath);
    expect(notice).not.toBeNull();
    expect(notice?.kind).toBe('deleted');
    // Buffer preserved in dirty state to protect data
    expect(docUi.tabs[0].dirty).toBe(true);
    expect(docUi.tabs[0].text).toBe('# My Note\nOriginal content');
  });

  it('allows user to ignore external version', async () => {
    await handleExternalFileChanged(filePath, 'external-hash-ignore', 1700000000);
    expect(getExternalNoticeForPath(filePath)).not.toBeNull();

    ignoreExternalNoticeForPath(filePath);
    expect(getExternalNoticeForPath(filePath)).toBeNull();

    // Subsequent events for the same hash are ignored
    await handleExternalFileChanged(filePath, 'external-hash-ignore', 1700000000);
    expect(getExternalNoticeForPath(filePath)).toBeNull();
  });

  it('acceptExternalForPath updates tab with disk content and clears notice', async () => {
    await handleExternalFileChanged(filePath, 'external-hash-update', 1700000000);
    expect(getExternalNoticeForPath(filePath)).not.toBeNull();

    mockInvoke.mockResolvedValueOnce({
      path: filePath,
      kind: { family: 'text', subtype: 'markdown' },
      hash: 'external-hash-update',
      content: '# My Note\nAccepted external content',
      totalSize: 45,
      loadedBytes: 45,
      isLargeFile: false,
      mtime: 1700000000,
    });

    await acceptExternalForPath(filePath);

    expect(getExternalNoticeForPath(filePath)).toBeNull();
    expect(docUi.tabs[0].text).toBe('# My Note\nAccepted external content');
    expect(docUi.tabs[0].baseHash).toBe('external-hash-update');
  });

  it('getWatchedFilesInput returns paths, known hashes and sizes for open tabs', () => {
    const input = getWatchedFilesInput();
    expect(input).toHaveLength(1);
    expect(input[0].path).toBe(filePath);
    expect(input[0].knownHash).toBe('initial-hash-111');
    expect(input[0].knownSize).toBeGreaterThan(0);
  });
});
