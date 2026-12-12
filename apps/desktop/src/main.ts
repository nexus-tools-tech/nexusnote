/**
 * Application entry point.
 *
 * Loading sequence:
 *   1. Webview loads inline splash HTML → window revealed immediately with splash
 *   2. Minimal bootstrap: locale → dynamic App import → Svelte mount
 *   3. Svelte mounted → splash fades out smoothly (300ms) revealing app shell
 *   4. Heavy background tasks (cache prune, font loading) deferred to idle/background
 */

/// <reference types="vite/client" />

function setSplashStatus(msg: string): void {
  const el = document.getElementById('splash-status');
  if (el) el.textContent = msg;
}

function hideSplash(): void {
  const hide = (window as Window & { __hideSplash?: () => void }).__hideSplash;
  if (hide) {
    hide();
    return;
  }
  const splash = document.getElementById('splash-screen');
  if (!splash) return;
  splash.classList.add('splash-hidden');
  setTimeout(() => splash.remove(), 400);
}

import './app.css';
import './styles/tokens.css';
import './styles/markdown-base.css';
import './styles/workbench.css';
import './styles/editor-chrome.css';
import './styles/editor-preview.css';
import './styles/cursor-chat.css';
import './styles/shell-tokens.css';
import './lib/stores/theme.svelte';
import '@vscode/codicons/dist/codicon.css';

// Sprint 4.2: Inject theme print stylesheet for editor print mode (CJK-optimized).
// The printCss is a CSS string (imported via ?inline) — injected into <head> so the
// browser's File > Print and window.print() use the correct typography layout.
import { printCss } from '@nexus-note/theme';
const printStyleEl = document.createElement('style');
printStyleEl.id = 'nexusnote-print-styles';
printStyleEl.textContent = printCss;
document.head.appendChild(printStyleEl);

import {
  getLogger,
  installGlobalJournalHooks,
  reDetectTauri,
  syncJournalSessionToBackend,
  setLogPathContext,
  errorFields,
} from '@nexus-note/logger';
import { initCrashReporter, checkPendingCrashOnStartup } from './lib/services/crash-reporter.svelte';
import { resolveLocale, getSplashMessage, t, onLocaleChange, setNativeSystemLocale } from '@nexus-note/i18n';
import { getSettings, applySettingsSideEffects } from './lib/stores/settings.svelte';
import './lib/stores/i18n.svelte';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { mark, PerfEvents, reportSummary } from '@nexus-note/logger/perf';

let windowRevealed = false;
let splashHidden = false;

/** Reveal window immediately with splash screen so the user gets instant startup feedback */
async function revealStartupWindow(): Promise<void> {
  if (windowRevealed) return;
  try {
    const win = getCurrentWindow();
    await win.maximize();
    await win.show();
    await win.setFocus();
    windowRevealed = true;
  } catch {
    // web preview mode
  }
}

// Reveal startup window immediately
void revealStartupWindow();

setSplashStatus(getSplashMessage('starting', getSettings().language));

function syncDocumentTitle(): void {
  document.title = t('app.title');
}

onLocaleChange(syncDocumentTitle);

/** WebView2 + asset:// mis-measures 100vh; pin shell height to the webview viewport. */
function syncAppViewportHeight(): void {
  document.documentElement.style.setProperty('--app-height', `${window.innerHeight}px`);
}
syncAppViewportHeight();
window.addEventListener('resize', syncAppViewportHeight, { passive: true });

mark(PerfEvents.APP_START);

const log = getLogger('App');

async function start(): Promise<void> {
  // Guarantee window is shown with splash
  void revealStartupWindow();

  // Non-blocking OS info retrieval for log path redaction
  void (async () => {
    try {
      const { invoke } = await import('@nexus-note/ipc');
      const info = await invoke<{ home_dir: string; locale?: string }>('get_os_info');
      if (info.home_dir) {
        setLogPathContext({ homeDir: info.home_dir });
      }
      if (info.locale) {
        setNativeSystemLocale(info.locale);
      }
    } catch (e) {
      log.warn('Failed to resolve home directory for log path redaction', { ...errorFields(e) });
    }
  })();

  await reDetectTauri();
  installGlobalJournalHooks();
  initCrashReporter();
  void syncJournalSessionToBackend();
  log.info('Application starting', { platform: navigator.platform });
  await bootstrap();
  void checkPendingCrashOnStartup();
}

void start();

function showErrorOnSplash(message: string, detail: string): void {
  const splash = document.getElementById('splash-screen');
  if (splash) {
    splash.innerHTML = `
      <div style="color:#e74c3c;padding:24px;text-align:center;max-width:90vw;font-family:monospace;">
        <h2 style="margin:0 0 16px;font-size:18px;display:flex;align-items:center;justify-content:center;gap:8px;">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          <span>${getSplashMessage('startupFailed', getSettings().language)}</span>
        </h2>
        <pre style="text-align:left;max-width:100%;overflow:auto;font-size:12px;
             background:rgba(0,0,0,0.3);padding:16px;border-radius:8px;
             white-space:pre-wrap;word-break:break-word;">${escapeHtml(message)}\n\n${escapeHtml(detail)}</pre>
      </div>`;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Defer font loading to after the editor is interactive.
 * Fonts compete with JS parse/compile on the critical startup path — deferring
 * them to requestIdleCallback ensures they don't delay first meaningful paint.
 * Falls back to setTimeout(2s) when requestIdleCallback is unavailable.
 */
function loadFontsDeferred(): void {
  const load = (): void => {
    void Promise.all([
      // @ts-expect-error — fontsource packages load CSS side-effects; Vite resolves them at build time
      import('@fontsource-variable/jetbrains-mono'),
      // @ts-expect-error — fontsource packages load CSS side-effects; Vite resolves them at build time
      import('@fontsource-variable/noto-sans-sc'),
    ]);
  };
  if (typeof requestIdleCallback !== 'undefined') {
    requestIdleCallback(load, { timeout: 3000 });
  } else {
    setTimeout(load, 2000);
  }
}

// ── 挂载 Svelte ──────────────────────────────────────────────────────
let app: Awaited<ReturnType<(typeof import('svelte'))['mount']>> | undefined;
let mountFailed = false;

async function bootstrap(): Promise<void> {
  try {
    setSplashStatus(getSplashMessage('loadingLocale', getSettings().language));
    await applySettingsSideEffects();
    syncDocumentTitle();
    log.info('Locale loaded', { locale: resolveLocale(getSettings().language) });

    // Handle OS file association / deep-link argv as early as possible.
    const { setupStartupArgsListeners } = await import('./lib/hooks/startupArgs');
    await setupStartupArgsListeners();

    // Dynamic import: avoid blocking splash on the full editor dependency graph.
    setSplashStatus(getSplashMessage('loadingApp', getSettings().language));
    const [{ mount }, { default: App }] = await Promise.all([
      import('svelte'),
      import('./App.svelte'),
    ]);

    // Register handlers before first paint so DocumentPane can resolve PDF/image viewers.
    const { initDocumentHandlerStack } = await import('./lib/handlers/init-handlers');
    initDocumentHandlerStack();

    // Fonts are deferred to idle callback — they compete with JS parse/compile
    // during the critical startup path even when using non-blocking void Promise.all.
    // Loading them after the editor is interactive ensures first paint is not delayed.
    loadFontsDeferred();

    setSplashStatus(getSplashMessage('mountingUi', getSettings().language));
    mark(PerfEvents.SVELTE_MOUNT);
    app = mount(App, { target: document.getElementById('root')! });
    mark(PerfEvents.SVELTE_MOUNTED);
    log.info('Svelte mount complete');

    const { registerKeybindings } = await import('./lib/commands/keybindings');
    registerKeybindings();

    void showApp();

    const { hostExtension } = await import('@nexus-note/host-extension');
    await hostExtension.init();
    const { setupCloseHandler } = await import('./lib/hooks/closeHandler');
    const { initAiStore } = await import('./lib/stores/ai.svelte');
    const { initAgentFileListener } = await import('./lib/ai/doc-intel-bridge');
    const { initFileChangeListener, initWorkspaceFromStorage } = await import(
      './lib/stores/file-system.svelte'
    );
    void initAiStore();
    void initAgentFileListener();
    void initFileChangeListener();
    // 恢复上次的工作区（若启动参数已打开则内部跳过，单工作区不冲突）
    void initWorkspaceFromStorage();
    await setupCloseHandler();
    const { setupFileDropListener } = await import('./lib/hooks/fileDrop');
    void setupFileDropListener();
    hostExtension.updater?.start(true);
  } catch (e) {
    mountFailed = true;
    log.error('Application bootstrap failed', { ...errorFields(e), stack: e instanceof Error ? e.stack : undefined });
    showErrorOnSplash(
      e instanceof Error ? e.message : String(e),
      e instanceof Error ? (e.stack ?? '') : '',
    );
    void showApp();
  }
}

// ── Svelte 挂载完成 → Splash 淡出 → 显现主工作区 ────────────────────
async function showApp(): Promise<void> {
  if (splashHidden) return;
  splashHidden = true;

  if (!mountFailed) {
    mark(PerfEvents.SPLASH_HIDE);
    hideSplash();
  }

  try {
    syncAppViewportHeight();
    mark(PerfEvents.WINDOW_SHOW);
    const win = getCurrentWindow();
    await win.maximize();
    await win.show();
    syncAppViewportHeight();
    window.dispatchEvent(new Event('app-viewport-sync'));
    log.info('App shown and splash hidden');
  } catch (e) {
    log.error('Failed to show window', { ...errorFields(e) });
  }
}

// Safety net: reveal UI even if bootstrap hangs on a dynamic import.
setTimeout(() => {
  if (!splashHidden) {
    log.warn('Startup timeout (6s), forcing splash hide');
    void showApp();
  }
}, 6000);

// Track editor readiness for perf logging only (not gated on window show).
document.addEventListener(
  'editor-ready',
  () => {
    log.info('Editor ready');
    // Report perf summary once the full startup pipeline is complete.
    // In DEV mode this prints a console.table; in production it's a no-op.
    try {
      reportSummary();
    } catch {
      /* perf module may not be initialized */
    }
  },
  { once: true },
);

export default app;
