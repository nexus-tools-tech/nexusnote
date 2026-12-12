import { invoke } from '@nexus-note/ipc';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getLogger, errorFields } from '@nexus-note/logger';
import { promptDefaultHandler } from '../stores/default-handler-prompt.svelte';
import { prepareCloseAllTabs } from '../stores/doc-model.svelte';
import hostExtension from '@nexus-note/host-extension';

const log = getLogger('CloseHandler');

const CONFIRMED_KEY = 'nexusnote-default-handler-confirmed';
const DISMISSED_KEY = 'nexusnote-default-handler-dismissed';

let closeHandlerInstalled = false;
let closing = false;

async function isTauriRuntime(): Promise<boolean> {
  try {
    await import('@tauri-apps/api/window');
    return true;
  } catch {
    return false;
  }
}

async function performClose(): Promise<void> {
  if (closing) return;
  closing = true;

  try {
    // When the updater is already installing and restarting, unsaved tabs were
    // verified in ensureCleanBeforeRestart() — do not re-prompt or block close.
    if (hostExtension.updater?.getState().installing) {
      await getCurrentWindow().close();
      return;
    }

    const canClose = await prepareCloseAllTabs();
    if (!canClose) return;

    const win = getCurrentWindow();

    const alreadyConfirmed = localStorage.getItem(CONFIRMED_KEY) === '1';
    const alreadyDismissed = localStorage.getItem(DISMISSED_KEY) === '1';

    if (!alreadyConfirmed && !alreadyDismissed) {
      let isDefault = true;

      try {
        isDefault = await invoke<boolean>('is_default_markdown_handler');
      } catch {
        // Detection failed — don't block closing with a prompt.
        isDefault = true;
      }

      if (isDefault) {
        localStorage.setItem(CONFIRMED_KEY, '1');
      } else {
        const setDefault = await promptDefaultHandler();

        if (setDefault) {
          try {
            await invoke('register_as_default_markdown_handler');
            localStorage.setItem(CONFIRMED_KEY, '1');
          } catch (err) {
            log.error('Failed to register default markdown handler', { ...errorFields(err) });
          }
        } else {
          localStorage.setItem(DISMISSED_KEY, '1');
        }
      }
    }

    await win.close();
  } finally {
    closing = false;
  }
}

export async function requestAppClose(): Promise<void> {
  if (!(await isTauriRuntime())) {
    window.close();
    return;
  }
  await performClose();
}

export async function setupCloseHandler(): Promise<void> {
  if (closeHandlerInstalled || !(await isTauriRuntime())) return;
  closeHandlerInstalled = true;

  const win = getCurrentWindow();
  await win.onCloseRequested(async (event) => {
    // Second pass while performClose() is calling win.close(), or updater is
    // actively installing and restarting — do not block window shutdown.
    if (closing || hostExtension.updater?.getState().installing) return;
    event.preventDefault();
    await performClose();
  });

  // Non-blocking background check for default handler (does not block window bootstrap)
  void (async () => {
    try {
      if (await invoke<boolean>('is_default_markdown_handler')) {
        localStorage.setItem(CONFIRMED_KEY, '1');
      }
    } catch {
      // ignore
    }
  })();
}
