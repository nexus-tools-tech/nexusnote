/**
 * ChromeHitDebug — temporary diagnostics for intermittent dead clicks on
 * titlebar window controls / activity-bar settings.
 *
 * Logs at WARN so they always hit console + Tauri write_log (file min=INFO).
 * Remove once the intermittent issue is confirmed fixed.
 */

import { getLogger, errorFields } from '@nexus-note/logger';

const log = getLogger('ChromeHitDebug');

let seq = 0;
let captureInstalled = false;

function nextId(action: string): string {
  seq += 1;
  return `${action}#${seq}-${Date.now().toString(36)}`;
}

function describeEl(el: Element | null): Record<string, unknown> {
  if (!el || !(el instanceof Element)) return { tag: null };
  const html = el as HTMLElement;
  let cs: CSSStyleDeclaration | null = null;
  try {
    cs = typeof window !== 'undefined' ? window.getComputedStyle(html) : null;
  } catch {
    cs = null;
  }
  return {
    tag: el.tagName.toLowerCase(),
    id: html.id || undefined,
    class: (html.className && String(html.className).slice(0, 120)) || undefined,
    role: html.getAttribute('role') || undefined,
    aria: html.getAttribute('aria-label') || undefined,
    pe: cs?.pointerEvents,
    z: cs?.zIndex,
    pos: cs?.position,
    appRegion: cs?.getPropertyValue('-webkit-app-region') || cs?.getPropertyValue('app-region') || undefined,
    dragAttr: html.hasAttribute('data-tauri-drag-region')
      ? (html.getAttribute('data-tauri-drag-region') ?? 'true')
      : undefined,
    rect: (() => {
      try {
        const r = html.getBoundingClientRect();
        return {
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      } catch (e) {
        log.debug('Element rect unavailable', { ...errorFields(e) });
        return undefined;
      }
    })(),
  };
}

function overlayStackAt(x: number, y: number): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  try {
    const all = document.querySelectorAll('body *');
    for (const el of all) {
      if (!(el instanceof Element)) continue;
      const html = el as HTMLElement;
      let cs: CSSStyleDeclaration;
      try {
        cs = getComputedStyle(html);
      } catch {
        continue;
      }
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (cs.pointerEvents === 'none') continue;
      const pos = cs.position;
      if (pos !== 'fixed' && pos !== 'absolute' && pos !== 'sticky') continue;
      const r = html.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      // skip tiny / zero-size
      if (r.width < 2 || r.height < 2) continue;
      // only interesting if it covers a meaningful area or is high z
      const z = cs.zIndex;
      out.push({
        ...describeEl(html),
        covers: { w: Math.round(r.width), h: Math.round(r.height) },
        zRaw: z,
      });
      if (out.length >= 12) break;
    }
  } catch {
    /* ignore */
  }
  return out;
}

function modalFlags(): Record<string, unknown> {
  try {
    // Dynamic import avoided — read DOM markers + known class hooks.
    const prefs = !!document.querySelector('.overlay, [aria-modal="true"], .perm-overlay');
    const splash = !!document.getElementById('splash-screen');
    return {
      ariaModalCount: document.querySelectorAll('[aria-modal="true"]').length,
      fixedOverlayLike: prefs,
      splashPresent: splash,
      splashHidden: splash
        ? document.getElementById('splash-screen')?.classList.contains('splash-hidden')
        : undefined,
    };
  } catch {
    return {};
  }
}

export type ChromeAction =
  | 'minimize'
  | 'maximize'
  | 'close'
  | 'settings'
  | 'aiPanel'
  | 'update'
  | 'activityView';

function snapshotPointer(e: PointerEvent | MouseEvent, action: ChromeAction, phase: string) {
  const x = e.clientX;
  const y = e.clientY;
  let fromPoint: Element | null = null;
  try {
    fromPoint = document.elementFromPoint(x, y);
  } catch {
    /* ignore */
  }
  const target = e.target as Element | null;
  const current = e.currentTarget as Element | null;
  const mismatch =
    !!current &&
    !!fromPoint &&
    current !== fromPoint &&
    !current.contains(fromPoint) &&
    !fromPoint.contains(current);

  return {
    action,
    phase,
    type: e.type,
    button: 'button' in e ? e.button : undefined,
    buttons: 'buttons' in e ? e.buttons : undefined,
    pointerType: e instanceof PointerEvent ? e.pointerType : undefined,
    pointerId: e instanceof PointerEvent ? e.pointerId : undefined,
    isPrimary: e instanceof PointerEvent ? e.isPrimary : undefined,
    clientX: x,
    clientY: y,
    defaultPrevented: e.defaultPrevented,
    cancelable: e.cancelable,
    eventPhase: e.eventPhase,
    timeStamp: Math.round(e.timeStamp),
    activeElement: describeEl(document.activeElement),
    target: describeEl(target),
    currentTarget: describeEl(current),
    elementFromPoint: describeEl(fromPoint),
    hitMismatch: mismatch,
    overlaysAtPoint: overlayStackAt(x, y),
    modals: modalFlags(),
    visibility: document.visibilityState,
    hasFocus: document.hasFocus?.() ?? undefined,
  };
}

/** Log one chrome interaction step. Returns correlation id. */
export function chromeHitLog(
  action: ChromeAction,
  phase: string,
  e?: PointerEvent | MouseEvent | null,
  extra?: Record<string, unknown>,
): string {
  const id = nextId(action);
  const base = e
    ? snapshotPointer(e, action, phase)
    : { action, phase, type: 'none', modals: modalFlags() };
  // WARN so it always reaches file logs even when console level is INFO.
  log.warn(`[CHROME_HIT] ${id} ${phase}`, { ...base, ...extra, id });
  // Also mirror to console with a loud prefix for DevTools filtering.
  try {
    console.warn(`[CHROME_HIT] ${id}`, phase, { ...base, ...extra });
  } catch {
    /* ignore */
  }
  return id;
}

export function chromeHitResult(
  id: string,
  action: ChromeAction,
  ok: boolean,
  extra?: Record<string, unknown>,
): void {
  log.warn(`[CHROME_HIT] ${id} result`, { action, ok, ...extra, id });
  try {
    console.warn(`[CHROME_HIT] ${id} result`, { action, ok, ...extra });
  } catch {
    /* ignore */
  }
}

/**
 * Install capture-phase listeners so we still see events that never reach
 * button handlers (stolen by overlays / drag / OS).
 */
export function installChromeHitCapture(): () => void {
  if (captureInstalled || typeof document === 'undefined') return () => {};
  captureInstalled = true;

  const interesting = (el: EventTarget | null): ChromeAction | null => {
    if (!(el instanceof Element)) return null;
    const btn = el.closest(
      '.win-control, .win-control-close, .activity-bar-item, .titlebar .icon-btn, .update-btn',
    );
    if (!btn) return null;
    if (btn.classList.contains('win-control-close')) return 'close';
    if (btn.classList.contains('win-control')) {
      const label = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
      if (label.includes('min') || label.includes('最小化')) return 'minimize';
      if (label.includes('max') || label.includes('restore') || label.includes('最大化') || label.includes('还原'))
        return 'maximize';
      return 'maximize';
    }
    if (btn.classList.contains('update-btn')) return 'update';
    if (btn.classList.contains('icon-btn')) return 'aiPanel';
    const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
    if (aria.includes('setting') || aria.includes('设置') || aria.includes('preferences')) return 'settings';
    return 'activityView';
  };

  const onCapture = (e: Event) => {
    const pe = e as PointerEvent;
    const action = interesting(e.target);
    if (!action) {
      // Near top-right chrome but missed controls?
      if (pe.clientY <= 40 && pe.clientX >= window.innerWidth - 200) {
        chromeHitLog('close', `capture-${e.type}-NEAR_CONTROLS_MISS`, pe, {
          note: 'pointer in titlebar-right band but not on a control',
        });
      }
      return;
    }
    chromeHitLog(action, `capture-${e.type}`, pe);
  };

  const types = ['pointerdown', 'pointerup', 'click', 'mousedown', 'mouseup'] as const;
  for (const t of types) {
    document.addEventListener(t, onCapture, true);
  }

  log.warn('[CHROME_HIT] capture listeners installed');

  return () => {
    for (const t of types) {
      document.removeEventListener(t, onCapture, true);
    }
    captureInstalled = false;
    log.warn('[CHROME_HIT] capture listeners removed');
  };
}
