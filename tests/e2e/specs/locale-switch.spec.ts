/**
 * Locale switch E2E — guards the original "switching language jumps back
 * to English" regression class:
 *   settings → language → German → UI turns German → restart → still German.
 *
 * Selectors are language-independent (data-chrome-action, .prefs-shell).
 * Only the asserted visible strings are locale-specific.
 *
 * @group i18n
 */

import { $, browser, expect } from '@wdio/globals';

const SETTINGS_GEAR = 'button[data-chrome-action="settings"]';
const PREFS_SHELL = '.prefs-shell';
const PREFS_TITLE = '.prefs-shell .sidebar-header h2';
const LANGUAGE_SELECT = '.prefs-shell select';
const CLOSE_BTN = '.prefs-shell .close-btn';

const DE_TITLE = 'Einstellungen';

async function waitForAppReady(): Promise<void> {
  await browser.waitUntil(
    async () => {
      const splashGone = !(await $('#splash-screen').isExisting());
      const shell = await $('.app-shell').isExisting();
      return splashGone && shell;
    },
    { timeout: 30000, timeoutMsg: 'App shell did not become ready' },
  );
}

async function openPreferences(): Promise<void> {
  const gear = await $(SETTINGS_GEAR);
  await gear.waitForExist({ timeout: 10000 });
  await gear.click();
  await $(PREFS_SHELL).waitForExist({ timeout: 10000 });
}

async function getStoredLanguage(): Promise<string | null> {
  return browser.execute(() => {
    try {
      const raw = localStorage.getItem('nexus-note-settings');
      if (!raw) return null;
      return (JSON.parse(raw) as { language?: string }).language ?? null;
    } catch {
      return null;
    }
  });
}

async function setLanguage(value: string): Promise<void> {
  const select = await $(LANGUAGE_SELECT);
  await select.waitForExist({ timeout: 10000 });
  await select.selectByAttribute('value', value);
}

async function closePreferences(): Promise<void> {
  const close = await $(CLOSE_BTN);
  await close.click();
  await browser.waitUntil(async () => !(await $(PREFS_SHELL).isExisting()), {
    timeout: 10000,
    timeoutMsg: 'Preferences modal did not close',
  });
}

describe('Locale switch', () => {
  it('switches the UI to German and persists the choice', async () => {
    await waitForAppReady();
    await openPreferences();
    const originalTitle = await $(PREFS_TITLE).getText();
    const original = (await $(LANGUAGE_SELECT).getValue()) || 'auto';

    try {
      await setLanguage('de');

      // UI re-renders in German without losing the open modal.
      await browser.waitUntil(async () => (await $(PREFS_TITLE).getText()) === DE_TITLE, {
        timeout: 10000,
        timeoutMsg: 'Preferences title did not turn German',
      });
      expect(await getStoredLanguage()).toBe('de');
      await closePreferences();

      // Restart the app — the choice must survive.
      await browser.reloadSession();
      await waitForAppReady();
      expect(await getStoredLanguage()).toBe('de');

      await openPreferences();
      await browser.waitUntil(async () => (await $(PREFS_TITLE).getText()) === DE_TITLE, {
        timeout: 10000,
        timeoutMsg: 'Preferences title not German after restart',
      });
      await closePreferences();
    } finally {
      // Restore the pre-test language so later specs start clean.
      await openPreferences();
      await setLanguage(original);
      await browser.waitUntil(async () => (await $(PREFS_TITLE).getText()) === originalTitle, {
        timeout: 10000,
        timeoutMsg: 'Preferences language did not restore',
      });
      await closePreferences();
    }
  });
});
