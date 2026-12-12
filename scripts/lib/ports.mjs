/** Shared frontend dev/preview port (was 12825, bumped +1). */
export const DESKTOP_DEV_PORT = 12826;

/** Use 127.0.0.1 — matches Tauri WebView2 dev URL resolution on Windows. */
export const desktopDevUrl = () => `http://127.0.0.1:${DESKTOP_DEV_PORT}`;
export const desktopDevWsUrl = () => `ws://127.0.0.1:${DESKTOP_DEV_PORT}`;
