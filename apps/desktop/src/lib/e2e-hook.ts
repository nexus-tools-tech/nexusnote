/**
 * WebDriver E2E hooks — enabled only when VITE_E2E_HOOKS=true at build time.
 *
 * Exposes minimal read/write access to the active Milkdown editor so smoke
 * tests do not depend on fragile contenteditable keystroke simulation.
 */

export interface E2eEditorHook {
  getMarkdown: () => string;
  setMarkdown?: (text: string) => void;
  focus?: () => void;
}

export interface NexusNoteE2EApi {
  getMarkdown: () => string;
  setMarkdown: (text: string) => void;
  focus?: () => void;
}

declare global {
  interface Window {
    __nexusnoteE2E?: NexusNoteE2EApi;
  }
}

export function isE2eHooksEnabled(): boolean {
  return import.meta.env.VITE_E2E_HOOKS === 'true';
}

export function registerE2eEditorHook(handle: E2eEditorHook): void {
  if (!isE2eHooksEnabled()) return;

  window.__nexusnoteE2E = {
    getMarkdown: () => handle.getMarkdown(),
    setMarkdown: (text: string) => {
      if (handle.setMarkdown) {
        handle.setMarkdown(text);
        return;
      }
      throw new Error('E2E setMarkdown not available on active editor');
    },
    focus: handle.focus,
  };
}

export function clearE2eEditorHook(): void {
  if (!isE2eHooksEnabled()) return;
  delete window.__nexusnoteE2E;
}
