import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMdEditor, type EditorHandle } from '../index';

describe('Slash menu repeated invocation and AI pinned header', () => {
  let parent: HTMLDivElement;
  let handle: EditorHandle;
  let slashAction: string | null = null;

  beforeEach(async () => {
    parent = document.createElement('div');
    document.body.appendChild(parent);
    slashAction = null;
    handle = await createMdEditor({
      parent,
      doc: '',
      onSlashAiAction: (action) => {
        slashAction = action;
      },
    });
    // Wait for SlashProvider to attach element
    await new Promise((r) => setTimeout(r, 60));
  });

  afterEach(() => {
    handle?.destroy();
    parent?.remove();
  });

  it('attaches .nexus-slash-ai-header to .milkdown-slash-menu', () => {
    const menuEl = parent.querySelector<HTMLElement>('.milkdown-slash-menu');
    expect(menuEl).toBeTruthy();
    const header = menuEl?.querySelector('.nexus-slash-ai-header');
    expect(header).toBeTruthy();
    const items = header?.querySelectorAll('.nexus-slash-ai-item');
    expect(items?.length).toBe(2);
  });

  it('clicking AI item removes slash, triggers action, and allows subsequent slash invocation multiple times', async () => {
    const menuEl = parent.querySelector<HTMLElement>('.milkdown-slash-menu')!;
    expect(menuEl).toBeTruthy();

    const pm = parent.querySelector<HTMLElement>('.ProseMirror')!;
    expect(pm).toBeTruthy();
    pm.focus();

    // Round 1: type "/" and click prompt
    handle.setSelection(1, 1);
    handle.insertMarkdown('/');
    await new Promise((r) => setTimeout(r, 80));
    expect(menuEl.getAttribute('data-show')).toBe('true');

    const promptBtn = menuEl.querySelector<HTMLButtonElement>('.nexus-slash-ai-item[data-action="prompt"]')!;
    promptBtn.click();
    expect(slashAction).toBe('prompt');
    await new Promise((r) => setTimeout(r, 80));
    expect(menuEl.getAttribute('data-show')).toBe('false');
    expect(menuEl.style.display).not.toBe('none');

    // Round 2: type "/" and click complete
    handle.insertMarkdown('/');
    await new Promise((r) => setTimeout(r, 80));
    expect(menuEl.getAttribute('data-show')).toBe('true');

    const completeBtn = menuEl.querySelector<HTMLButtonElement>('.nexus-slash-ai-item[data-action="complete"]')!;
    completeBtn.click();
    expect(slashAction).toBe('complete');
    await new Promise((r) => setTimeout(r, 80));
    expect(menuEl.getAttribute('data-show')).toBe('false');
    expect(menuEl.style.display).not.toBe('none');

    // Round 3: type "/" a 3rd time - still opens!
    handle.insertMarkdown('/');
    await new Promise((r) => setTimeout(r, 80));
    expect(menuEl.getAttribute('data-show')).toBe('true');
  });

  it('pinned header stays attached when switching tabs', async () => {
    const menuEl = parent.querySelector<HTMLElement>('.milkdown-slash-menu')!;
    expect(menuEl).toBeTruthy();

    const pm = parent.querySelector<HTMLElement>('.ProseMirror')!;
    pm.focus();
    handle.setSelection(1, 1);
    handle.insertMarkdown('/');
    await new Promise((r) => setTimeout(r, 80));
    expect(menuEl.getAttribute('data-show')).toBe('true');

    // Pinned header exists at first child
    expect(menuEl.firstElementChild?.classList.contains('nexus-slash-ai-header')).toBe(true);

    // Click on another tab if present
    const tabs = menuEl.querySelectorAll<HTMLElement>('.tab-group li');
    if (tabs.length > 1) {
      tabs[1].dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
      // Pinned header is still at the top
      expect(menuEl.firstElementChild?.classList.contains('nexus-slash-ai-header')).toBe(true);
    }
  });
});
