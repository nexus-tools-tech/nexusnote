<script lang="ts">
  /**
   * TitleBar — VS Code-style top bar with menu and window controls.
   *
   * Drag rule (critical): ONLY the empty center strip may be a Tauri drag
   * target. Window / menu / account controls must NEVER carry
   * data-tauri-drag-region — Tauri absorbs mousedown on drag regions and
   * intermittently kills click handlers (especially on WebView2).
   */

  import { onMount } from 'svelte';
  import MenuBar from '../ui/MenuBar.svelte';
  import WorkspaceSwitcher from './WorkspaceSwitcher.svelte';
  import AppIcon from '../ui/AppIcon.svelte';
  import hostExtension from '@nexus-note/host-extension';
  import { getAiPanelOpen, toggleAiPanel } from '../stores/ai-panel.svelte';
  import { t } from '@nexus-note/i18n';
  import { getLogger, errorFields } from '@nexus-note/logger';
  import Codicon from '../ui/Codicon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import I18nBridge from '../ui/I18nBridge.svelte';
  import { chromeHitLog, chromeHitResult, installChromeHitCapture } from '../hooks/chromeHitDebug';

  const log = getLogger('TitleBar');
  const updater = $derived(hostExtension.updater?.getState());
  const readyToRestart = $derived(updater?.readyToRestart ?? false);
  const updateInstalling = $derived(updater?.installing ?? false);
  const aiPanelOpen = $derived(getAiPanelOpen());

  interface Props {
    onOpenCommandPalette: () => void;
  }

  let { onOpenCommandPalette }: Props = $props();

  function detectTauri(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  }

  // Sync detect so I18nBridge remounts never hide controls while awaiting IPC.
  let isTauri = $state(detectTauri());
  let isMaximized = $state(false);

  /** Chrome actions must run on pointerdown — click is unreliable near drag regions. */
  function guardChromePointer(
    e: PointerEvent,
    action: 'minimize' | 'maximize' | 'close' | 'aiPanel' | 'update',
  ): string | null {
    const id = chromeHitLog(action, 'handler-pointerdown', e, {
      isTauri,
      isMaximized,
      updateInstalling,
    });
    if (e.button !== 0) {
      chromeHitResult(id, action, false, { reason: 'non-primary-button', button: e.button });
      return null;
    }
    e.stopPropagation();
    e.preventDefault();
    chromeHitLog(action, 'handler-armed', e, { id, prevented: true });
    return id;
  }

  async function handleMinimize(id: string) {
    const t0 = performance.now();
    chromeHitLog('minimize', 'api-start', null, { id });
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().minimize();
      chromeHitResult(id, 'minimize', true, { ms: Math.round(performance.now() - t0) });
    } catch (e) {
      log.error('Window minimize failed', { ...errorFields(e), id });
      chromeHitResult(id, 'minimize', false, {
        ...errorFields(e),
        ms: Math.round(performance.now() - t0),
      });
    }
  }

  async function handleMaximize(id: string) {
    const t0 = performance.now();
    chromeHitLog('maximize', 'api-start', null, { id, wasMaximized: isMaximized });
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      const max = await win.isMaximized();
      if (max) {
        await win.unmaximize();
      } else {
        await win.maximize();
      }
      isMaximized = !max;
      chromeHitResult(id, 'maximize', true, {
        ms: Math.round(performance.now() - t0),
        nowMaximized: isMaximized,
        apiWasMaximized: max,
      });
    } catch (e) {
      log.error('Window maximize failed', { ...errorFields(e), id });
      chromeHitResult(id, 'maximize', false, {
        ...errorFields(e),
        ms: Math.round(performance.now() - t0),
      });
    }
  }

  async function handleClose(id: string) {
    const t0 = performance.now();
    chromeHitLog('close', 'api-start', null, { id });
    try {
      const { requestAppClose } = await import('../hooks/closeHandler');
      await requestAppClose();
      chromeHitResult(id, 'close', true, { ms: Math.round(performance.now() - t0) });
    } catch (e) {
      log.error('Window close failed', { ...errorFields(e), id });
      chromeHitResult(id, 'close', false, {
        ...errorFields(e),
        ms: Math.round(performance.now() - t0),
      });
    }
  }

  onMount(() => {
    isTauri = detectTauri();
    chromeHitLog('minimize', 'titlebar-mount', null, { isTauri });
    const uninstallCapture = installChromeHitCapture();

    let unlistenResize: (() => void) | undefined;
    let cancelled = false;

    if (!isTauri) {
      return () => {
        cancelled = true;
        uninstallCapture();
      };
    }

    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        isMaximized = await win.isMaximized();
        unlistenResize = await win.onResized(async () => {
          try {
            isMaximized = await win.isMaximized();
          } catch {
            /* ignore */
          }
        });
      } catch (e) {
        if (!cancelled) log.debug('TitleBar window bind skipped', { ...errorFields(e) });
      }
    })();

    return () => {
      cancelled = true;
      unlistenResize?.();
      uninstallCapture();
      chromeHitLog('minimize', 'titlebar-unmount', null, {});
    };
  });
</script>

<div
  class="titlebar"
  style="background: var(--wb-titlebar-background); color: var(--wb-titlebar-foreground);"
>
  <div class="titlebar-left titlebar-interactive">
    <div class="titlebar-icon" aria-hidden="true">
      <AppIcon size={16} />
    </div>
    <MenuBar />
    <!-- Workspace switcher sits right after the menu (titlebar-left is no-drag, clicks work). -->
    <WorkspaceSwitcher />
  </div>

  <!-- ONLY this empty strip may start window drag. Do not nest buttons here. -->
  <div class="titlebar-drag titlebar-drag-grow" data-tauri-drag-region></div>

  <div class="titlebar-right titlebar-interactive">
    {#if isTauri && (readyToRestart || updateInstalling)}
      <button
        type="button"
        class="update-btn"
        disabled={updateInstalling}
        onpointerdown={(e) => {
          const id = guardChromePointer(e, 'update');
          if (!id || updateInstalling) {
            if (id) chromeHitResult(id, 'update', false, { reason: 'installing-or-rejected' });
            return;
          }
          chromeHitLog('update', 'restartApp', e, { id });
          void hostExtension.updater?.restartApp();
          chromeHitResult(id, 'update', true, {});
        }}
        title={updateInstalling ? t('titleBar.installingUpdate') : t('titleBar.installUpdate')}
      >
        {updateInstalling ? t('titleBar.installingUpdate') : t('titleBar.upgradeNow')}
      </button>
    {/if}
    <div class="titlebar-account titlebar-interactive">
      <IconButton
        name="comment-discussion"
        label={t('titleBar.aiPanel')}
        active={aiPanelOpen}
        onpointerdown={(e) => {
          const id = guardChromePointer(e, 'aiPanel');
          if (!id) return;
          toggleAiPanel();
          chromeHitResult(id, 'aiPanel', true, { openAfter: !aiPanelOpen });
        }}
      />
      {#if hostExtension.AccountPanelComponent}
        {@const AccountPanel = hostExtension.AccountPanelComponent}
        <I18nBridge>
          <AccountPanel />
        </I18nBridge>
      {/if}
    </div>
    {#if isTauri}
      <div class="win-controls titlebar-interactive">
        <button
          type="button"
          class="win-control"
          data-chrome-action="minimize"
          onpointerdown={(e) => {
            const id = guardChromePointer(e, 'minimize');
            if (!id) return;
            void handleMinimize(id);
          }}
          onclick={(e) => chromeHitLog('minimize', 'handler-click-unexpected', e)}
          onpointerup={(e) => chromeHitLog('minimize', 'handler-pointerup', e)}
          aria-label={t('titleBar.minimize')}
          title={t('titleBar.minimize')}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
          >
            <line x1="2" y1="6" x2="10" y2="6" />
          </svg>
        </button>
        <button
          type="button"
          class="win-control"
          data-chrome-action="maximize"
          onpointerdown={(e) => {
            const id = guardChromePointer(e, 'maximize');
            if (!id) return;
            void handleMaximize(id);
          }}
          onclick={(e) => chromeHitLog('maximize', 'handler-click-unexpected', e)}
          onpointerup={(e) => chromeHitLog('maximize', 'handler-pointerup', e)}
          aria-label={isMaximized ? t('titleBar.restore') : t('titleBar.maximize')}
          title={isMaximized ? t('titleBar.restore') : t('titleBar.maximize')}
        >
          {#if isMaximized}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="6" height="5" rx="1" />
              <path d="M9 4V3a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v2" />
            </svg>
          {:else}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              aria-hidden="true"
            >
              <rect x="2" y="2" width="8" height="8" rx="1" />
            </svg>
          {/if}
        </button>
        <button
          type="button"
          class="win-control win-control-close"
          data-chrome-action="close"
          onpointerdown={(e) => {
            const id = guardChromePointer(e, 'close');
            if (!id) return;
            void handleClose(id);
          }}
          onclick={(e) => chromeHitLog('close', 'handler-click-unexpected', e)}
          onpointerup={(e) => chromeHitLog('close', 'handler-pointerup', e)}
          aria-label={t('titleBar.close')}
          title={t('titleBar.close')}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
          >
            <line x1="3" y1="3" x2="9" y2="9" />
            <line x1="9" y1="3" x2="3" y2="9" />
          </svg>
        </button>
      </div>
    {/if}
  </div>
</div>

<style>
  .update-btn {
    height: 24px;
    padding: 0 10px;
    border: none;
    border-radius: var(--radius-sm, 4px);
    background: #0078d4;
    color: #fff;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
    -webkit-app-region: no-drag;
    app-region: no-drag;
    pointer-events: auto;
    position: relative;
    z-index: 30;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    transition: background-color 0.15s ease;
  }

  .update-btn:disabled {
    opacity: 0.75;
    cursor: wait;
    background: #0078d4;
  }

  .update-btn:not(:disabled):hover {
    background: #0063b1;
  }

  .update-btn:not(:disabled):active {
    background: #005090;
  }
</style>
