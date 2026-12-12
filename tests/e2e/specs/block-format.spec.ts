/**
 * Block-format E2E — MarkText-parity editing through the real UI:
 * grip-handle menu (Turn Into), keyboard chords, and right-click table tools.
 *
 * Strategy: seed documents through window.__nexusnoteE2E (VITE_E2E_HOOKS),
 * interact through the running app (grip hover/click, chords, right-click),
 * assert through the hook's getMarkdown. Skips gracefully without hooks.
 *
 * Run: `pnpm test:e2e` (full suite; smoke-only runs are unaffected).
 */

import { $, $$, browser, expect } from '@wdio/globals';

const DOC = `# First Song

A body paragraph for the block menu.

- item one
- item two
`;

const TABLE_DOC = `| A | B |
| --- | --- |
| 1 | 2 |
`;

async function hasHook(): Promise<boolean> {
  return browser.execute(() => !!window.__nexusnoteE2E);
}

async function setDoc(md: string): Promise<boolean> {
  return browser.execute((text) => {
    if (!window.__nexusnoteE2E) return false;
    window.__nexusnoteE2E.setMarkdown(text);
    return true;
  }, md);
}

async function readDoc(): Promise<string> {
  return browser.execute(() => {
    if (!window.__nexusnoteE2E) return '';
    return window.__nexusnoteE2E.getMarkdown();
  });
}

async function waitForEditor(): Promise<void> {
  await browser.waitUntil(
    async () => {
      const splashGone = !(await $('#splash-screen').isExisting());
      const crepe = await $('.milkdown .ProseMirror').isExisting();
      return splashGone && crepe;
    },
    { timeout: 30000, timeoutMsg: 'editor not ready' },
  );
}

async function focusEditor(): Promise<void> {
  const area = await $('.milkdown .ProseMirror');
  await area.waitForExist({ timeout: 10000 });
  await area.click();
}

async function chord(second: string): Promise<void> {
  // Ctrl+Q arms the chord leader (1500ms window), then the second stroke.
  await browser.keys(['Control', 'q']);
  await browser.pause(150);
  await browser.keys([second]);
  await browser.pause(400);
}

describe('Block format menu', () => {
  it('turns a paragraph into H2 through the grip menu', async () => {
    if (!(await hasHook())) {
      console.warn('Skipping: E2E hooks unavailable');
      return;
    }
    await waitForEditor();
    await setDoc(DOC);
    await browser.pause(400);

    // Hover the body paragraph so the block handle appears, then click the
    // grip (second operation-item) to open the block action menu.
    const paras = await $$('.milkdown .ProseMirror p');
    expect(paras.length).toBeGreaterThan(0);
    await paras[0]!.moveTo();
    const grip = await $$('.milkdown-block-handle .operation-item');
    expect(grip.length).toBe(2);
    await grip[1]!.click();

    const menu = await $('.block-action-menu');
    await menu.waitForDisplayed({ timeout: 5000 });

    // Turn Into flyout: heading block submenu is
    // [paragraph, h1..h6]; index 2 is H2. Hover first (CSS flyout), then click.
    const turnInto = await $('.block-action-menu .menu-group .has-sub');
    await turnInto.moveTo();
    await browser.pause(300);
    const rows = await $$('.block-action-menu .submenu .menu-item');
    expect(rows.length).toBeGreaterThanOrEqual(7);
    await rows[2]!.click();
    await browser.pause(400);

    const md = await readDoc();
    expect(md).toContain('## A body paragraph');
  });

  it('turns a paragraph into H3 through the Ctrl+Q chord', async () => {
    if (!(await hasHook())) {
      console.warn('Skipping: E2E hooks unavailable');
      return;
    }
    await waitForEditor();
    await setDoc(DOC);
    await browser.pause(400);
    await focusEditor();

    const paras = await $$('.milkdown .ProseMirror p');
    await paras[0]!.click();
    await browser.pause(200);
    await chord('3');

    const md = await readDoc();
    expect(md).toContain('### A body paragraph');
  });

  it('duplicates the caret block with Ctrl+Shift+P', async () => {
    if (!(await hasHook())) {
      console.warn('Skipping: E2E hooks unavailable');
      return;
    }
    await waitForEditor();
    await setDoc(DOC);
    await browser.pause(400);
    await focusEditor();

    const paras = await $$('.milkdown .ProseMirror p');
    await paras[0]!.click();
    await browser.pause(200);
    await browser.keys(['Control', 'Shift', 'p']);
    await browser.pause(400);

    const md = await readDoc();
    const hits = md.split('A body paragraph').length - 1;
    expect(hits).toBe(2);
  });

  it('inserts a table row through right-click table tools', async () => {
    if (!(await hasHook())) {
      console.warn('Skipping: E2E hooks unavailable');
      return;
    }
    await waitForEditor();
    await setDoc(TABLE_DOC);
    await browser.pause(400);

    const cells = await $$('.milkdown .ProseMirror td');
    expect(cells.length).toBeGreaterThan(0);
    await cells[0]!.click({ button: 'right' });

    const menu = await $('.block-action-menu');
    await menu.waitForDisplayed({ timeout: 5000 });

    // Table flyout trigger, then Insert Row Below (second row item).
    const groups = await $$('.block-action-menu .menu-group .has-sub');
    expect(groups.length).toBeGreaterThanOrEqual(1);
    await groups[groups.length - 1]!.moveTo();
    await browser.pause(300);
    const tableRows = await $$('.block-action-menu .submenu .menu-item');
    await tableRows[1]!.click();
    await browser.pause(400);

    const md = await readDoc();
    const pipeLines = md.split('\n').filter((line) => line.startsWith('|'));
    // header + delimiter + 2 body rows
    expect(pipeLines.length).toBe(4);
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
