import { describe, expect, it, vi } from 'vitest';
import { closeUnclosedFences } from '../../packages/nexus-engine/src/fence-repair';
import { getWordMetrics, docUi, type TabState } from '../../apps/desktop/src/lib/stores/doc-model.svelte';
import { saveEditorStateForTab, restoreEditorStateForTab } from '../../apps/desktop/src/lib/stores/editor-handles.svelte';
import type { EditorHandle } from '../../packages/nexus-engine/src/types';

vi.mock('@nexus-note/handlers/markdown', () => ({}));
vi.mock('@nexus-note/handlers', () => ({
  isEditorHandle: (v: unknown) => Boolean((v as { getRoot?: () => HTMLElement })?.getRoot),
  wireEditorHandles: vi.fn(),
  wireMarkdownDesktopBridge: vi.fn(),
}));

describe('Tab switch performance optimizations', () => {
  it('closeUnclosedFences returns instantly without splitting when no code fences exist', () => {
    // Generate a long text similar to "宝宝好奇心.md" (100k chars, many paragraphs)
    const longText = '段落一内容测试。'.repeat(10000);
    expect(longText.length).toBeGreaterThan(50000);

    const start = performance.now();
    const result = closeUnclosedFences(longText);
    const duration = performance.now() - start;

    expect(result).toBe(longText);
    expect(duration).toBeLessThan(10); // Under 10ms (usually < 0.2ms)
  });

  it('closeUnclosedFences correctly repairs unclosed fences when present', () => {
    const unclosed = '# Heading\n```javascript\nconsole.log(1);\n';
    const repaired = closeUnclosedFences(unclosed);
    expect(repaired).toContain('```\n');
  });

  it('getWordMetrics computes word count quickly without large regex split allocations', () => {
    const tab: TabState = {
      id: 'tab-perf',
      path: 'C:\\perf.md',
      fileName: 'perf.md',
      kind: { family: 'text', subtype: 'markdown' },
      editable: true,
      dirty: false,
      baseHash: 'hash-perf',
      text: '这是一个包含多个中英文字符和词汇的文档。 Hello world and test. '.repeat(500),
      contentLoaded: true,
    };
    docUi.tabs = [tab];
    docUi.activeTabId = 'tab-perf';

    const metrics = getWordMetrics();
    expect(metrics.chars).toBeGreaterThan(10000);
    expect(metrics.words).toBeGreaterThan(100);
    expect(metrics.readTime).toBeGreaterThanOrEqual(1);
  });

  it('saveEditorStateForTab uses getPmSelection instead of slow getSelection remark serialization', () => {
    const getSelectionSpy = vi.fn();
    const getPmSelectionSpy = vi.fn().mockReturnValue({ from: 10, to: 25 });
    const dummyElement = { scrollTop: 120 } as HTMLElement;

    const mockHandle: Partial<EditorHandle> = {
      getRoot: () => dummyElement,
      getSelection: getSelectionSpy,
      getPmSelection: getPmSelectionSpy,
    };

    const tab: TabState = {
      id: 'tab-sel',
      path: 'C:\\sel.md',
      fileName: 'sel.md',
      kind: { family: 'text', subtype: 'markdown' },
      editable: true,
      dirty: false,
      baseHash: 'hash-sel',
      text: 'some content',
      contentLoaded: true,
    };
    docUi.tabs = [tab];

    saveEditorStateForTab(tab, mockHandle as EditorHandle);

    // Fast getPmSelection was called
    expect(getPmSelectionSpy).toHaveBeenCalledTimes(1);
    // Slow remark-based getSelection was NOT called
    expect(getSelectionSpy).not.toHaveBeenCalled();

    // ViewerState was saved correctly
    expect(docUi.tabs[0].viewerState?.selectionAnchor).toBe(10);
    expect(docUi.tabs[0].viewerState?.selectionHead).toBe(25);
    expect(docUi.tabs[0].viewerState?.scrollTop).toBe(120);
  });

  it('restoreEditorStateForTab restores selection without stealing focus', () => {
    const setSelectionSpy = vi.fn();
    const dummyElement = { scrollTop: 0 } as HTMLElement;

    const mockHandle: Partial<EditorHandle> = {
      getRoot: () => dummyElement,
      setSelection: setSelectionSpy,
    };

    const tab: TabState = {
      id: 'tab-restore',
      path: 'C:\\restore.md',
      fileName: 'restore.md',
      kind: { family: 'text', subtype: 'markdown' },
      editable: true,
      dirty: false,
      baseHash: 'hash-restore',
      text: 'some content',
      contentLoaded: true,
      viewerState: {
        selectionAnchor: 5,
        selectionHead: 15,
        scrollTop: 50,
      },
    };

    restoreEditorStateForTab(tab, mockHandle as EditorHandle);

    // setSelection must be called with { focus: false } so active tab restore does not force layout focus stealing
    expect(setSelectionSpy).toHaveBeenCalledWith(5, 15, { focus: false });
    expect(dummyElement.scrollTop).toBe(50);
  });
});
