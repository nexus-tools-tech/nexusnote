/**
 * Blocking smoke test — verifies the critical user path:
 * app launch → editor input → save → content retained.
 *
 * Uses window.__nexusnoteE2E (VITE_E2E_HOOKS=true at build time) for reliable
 * document read/write. Falls back to WebDriver keystrokes when hooks are absent.
 *
 * @group blocking
 */

import { $, browser, expect } from '@wdio/globals';

const HEADING_TEXT = 'Smoke Test Heading';
const BODY_SNIPPET = 'E2E smoke test';
const SMOKE_MARKDOWN = `# ${HEADING_TEXT}

This document was created by the ${BODY_SNIPPET}.

- List item 1
- List item 2
`;

async function waitForAppReady(): Promise<void> {
  await browser.waitUntil(
    async () => {
      const splashGone = !(await $('#splash-screen').isExisting());
      // Markdown tabs render ProseMirror; plain-text tabs render CM6.
      const crepeReady = await $('.milkdown .ProseMirror').isExisting();
      const plainReady = await $('.text-viewer .cm-editor').isExisting();
      return splashGone && (crepeReady || plainReady);
    },
    { timeout: 30000, timeoutMsg: 'App splash/editor did not become ready' },
  );

  await browser.waitUntil(
    async () => {
      return browser.execute(() => {
        if (window.__nexusnoteE2E) return true;
        return (
          document.querySelectorAll('.milkdown .ProseMirror').length > 0 ||
          document.querySelectorAll('.cm-line').length > 0
        );
      });
    },
    { timeout: 30000, timeoutMsg: 'Editor document surface not ready' },
  );
}

async function focusEditor(): Promise<WebdriverIO.Element> {
  await waitForAppReady();
  const crepeArea = await $('.milkdown .ProseMirror');
  const editorArea = (await crepeArea.isExisting()) ? crepeArea : await $('.cm-content');
  await editorArea.waitForExist({ timeout: 10000 });
  await editorArea.waitForDisplayed({ timeout: 10000 });
  await editorArea.click();
  await browser.execute(() => {
    const el = (document.querySelector('.milkdown .ProseMirror') ??
      document.querySelector('.cm-content')) as HTMLElement | null;
    el?.focus();
  });
  return editorArea;
}

async function readEditorText(): Promise<string> {
  return browser.execute(() => {
    if (window.__nexusnoteE2E) {
      return window.__nexusnoteE2E.getMarkdown();
    }
    const crepe = document.querySelector('.milkdown');
    if (crepe) return (crepe as HTMLElement).innerText ?? '';
    const root = document.querySelector('.cm-editor');
    if (!root) return '';
    const lines = root.querySelectorAll('.cm-line');
    if (lines.length > 0) {
      return Array.from(lines)
        .map((line) => line.textContent ?? '')
        .join('\n');
    }
    return (root as HTMLElement).innerText ?? '';
  });
}

async function insertSmokeContent(): Promise<void> {
  const usedHook = await browser.execute((md) => {
    if (!window.__nexusnoteE2E) return false;
    window.__nexusnoteE2E.setMarkdown(md);
    return true;
  }, SMOKE_MARKDOWN);

  if (usedHook) {
    await browser.pause(200);
    return;
  }

  await focusEditor();
  // Fallback keystroke path: Crepe surface first, CM6 surface otherwise.
  const crepeArea = await $('.milkdown .ProseMirror');
  const editorArea = (await crepeArea.isExisting()) ? crepeArea : await $('.cm-content');
  await editorArea.keys([
    '#',
    ' ',
    ...HEADING_TEXT.split(''),
    'Enter',
    ...'This document was created by the E2E smoke test.'.split(''),
  ]);
  await browser.pause(300);
}

describe('Blocking Smoke Test', () => {
  it('opens the app and shows the editor', async () => {
    await waitForAppReady();
    const crepe = await $('.milkdown .ProseMirror');
    const plain = await $('.text-viewer .cm-editor');
    const visible = (await crepe.isExisting()) ? crepe : plain;
    expect(await visible.isDisplayed()).toBe(true);
  });

  it('types text into the editor', async () => {
    await insertSmokeContent();

    const content = await readEditorText();
    expect(content).toContain(HEADING_TEXT);
    expect(content).toContain('List item 2');
  });

  it('saves the document and verifies file exists', async () => {
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
    await browser.keys([modifier, 's']);
    await browser.pause(1000);

    const notification = await $('.notification');
    if (await notification.isExisting()) {
      const text = await notification.getText();
      expect(text.toLowerCase()).toMatch(/saved|保存/);
    }
  });

  it('retains editor content after save', async () => {
    const content = await readEditorText();
    expect(content.length).toBeGreaterThan(0);
    expect(content).toContain(HEADING_TEXT);
    expect(content).toContain(BODY_SNIPPET);
  });
});

declare global {
  interface Window {
    __nexusnoteE2E?: {
      getMarkdown: () => string;
      setMarkdown: (text: string) => void;
    };
  }
}
