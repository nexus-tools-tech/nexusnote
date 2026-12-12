/**
 * Backend backup for the interface language via @tauri-apps/plugin-store.
 *
 * localStorage remains the primary source of truth (synchronous, works in
 * web/dev). The backend store (`settings.dat` in app_data_dir) is a mirror
 * consulted only when localStorage has no usable language (cleared site
 * data, private mode, quota failure, corrupt JSON). Web builds without the
 * Tauri runtime silently skip the mirror.
 */

import { getLogger, errorFields } from '@nexus-note/logger';
import { isLocaleSupported, type LocaleMode } from '@nexus-note/i18n';

const log = getLogger('SettingsBackup');

const STORE_PATH = 'settings.dat';
const LANGUAGE_KEY = 'language';

type LazyStoreInstance = import('@tauri-apps/plugin-store').LazyStore;

let storePromise: Promise<LazyStoreInstance | null> | null = null;

function getStore(): Promise<LazyStoreInstance | null> {
  if (!storePromise) {
    storePromise = (async () => {
      try {
        const { LazyStore } = await import('@tauri-apps/plugin-store');
        const store = new LazyStore(STORE_PATH, { autoSave: 500, defaults: {} });
        await store.init();
        return store;
      } catch (e) {
        log.debug('Backend settings store unavailable (web fallback)', {
          ...errorFields(e),
        });
        return null;
      }
    })();
  }
  return storePromise;
}

/** Mirror the active language to the backend store. Best-effort, never throws. */
export async function backupLanguage(mode: LocaleMode): Promise<void> {
  try {
    const store = await getStore();
    if (!store) return;
    await store.set(LANGUAGE_KEY, mode);
    await store.save();
  } catch (e) {
    log.debug('Language backup skipped', { ...errorFields(e) });
  }
}

/** Read the mirrored language. Returns null when absent, invalid, or unavailable. */
export async function readBackedUpLanguage(): Promise<LocaleMode | null> {
  try {
    const store = await getStore();
    if (!store) return null;
    const value = await store.get<unknown>(LANGUAGE_KEY);
    if (value === 'auto') return 'auto';
    if (typeof value === 'string' && isLocaleSupported(value)) return value;
    return null;
  } catch (e) {
    log.debug('Language backup read skipped', { ...errorFields(e) });
    return null;
  }
}
