/**
 * Outline store — headings from EditorHandle or text fallback.
 */

import {
  buildOutlineFromText,
  type OutlineItem,
} from '@nexus-note/nexus-utils';
import type { EditorHandle } from '@nexus-note/nexus-engine';
import { getLogger, errorFields } from '@nexus-note/logger';

const log = getLogger('Outline');

export type { OutlineItem };

/** Reactive outline state — export object so Svelte 5 tracks updates across modules. */
export const outlineState = $state<{ items: OutlineItem[] }>({ items: [] });

// A single switch rebuilds the outline up to three times (pool activation,
// mount, late external sync) and the whole document is the input, so skip
// any rebuild whose text is identical to what we last scanned.
let lastOutlineSource: string | null = null;

export function clearOutline(): void {
  lastOutlineSource = null;
  outlineState.items = [];
}

export function rebuildOutline(text: string): void {
  if (text === lastOutlineSource) return;
  try {
    const previousCount = outlineState.items.length;
    outlineState.items = buildOutlineFromText(text);
    lastOutlineSource = text;
    if (outlineState.items.length !== previousCount) {
      log.debug('Outline rebuilt', {
        prevCount: previousCount,
        newCount: outlineState.items.length,
      });
    }
  } catch (e) {
    log.warn('Failed to rebuild outline (document structure may be incomplete)', {
      ...errorFields(e),
    });
    outlineState.items = [];
  }
}

export function rebuildOutlineFromHandle(handle: EditorHandle | null, fallbackText?: string): void {
  if (handle) {
    try {
      const headings = handle.getOutline();
      outlineState.items = headings.map((h, i) => ({
        id: h.id || `h-${i}`,
        text: h.text,
        level: h.level,
        offset: 0,
      }));
      // The handle path does not consume `text`, so any pending text-based
      // rebuild must not be suppressed by the next identical rebuildOutline.
      lastOutlineSource = null;
      return;
    } catch (e) {
      log.debug('Handle outline failed, falling back to text', { ...errorFields(e) });
    }
  }
  if (fallbackText != null) rebuildOutline(fallbackText);
}

export function getOutlineItems(): OutlineItem[] {
  return outlineState.items;
}

export function scrollToHeading(handle: EditorHandle | null, headingId: string): void {
  if (!handle) return;
  // The handle matches the heading by node attr id, then by slugified heading
  // text, and scrolls via a ProseMirror `scrollIntoView` transaction. No
  // byte-offset math — PM positions and markdown indices are different spaces.
  if (handle.scrollToHeading(headingId)) return;
  log.debug('Outline heading not found in editor', { headingId });
}
