/**
 * Shared keyboard chord normalization for the command registry and the
 * window-level keydown handler. Keep eventToKey() and normalizeShortcut()
 * on the same sort/token rules so editor-whitelisted shortcuts actually match.
 */

export function normalizeShortcut(shortcut: string): string {
  return shortcut
    .toLowerCase()
    .replace(/cmdorctrl/g, 'ctrl')
    .replace(/cmd/g, 'meta')
    .replace(/\s+/g, '')
    .split('+')
    .sort()
    .join('+');
}

/** Normalize multi-stroke chords like 'Ctrl+Q Ctrl+T' → 'ctrl+q ctrl+t'. */
export function normalizeChord(shortcut: string): string {
  return shortcut
    .toLowerCase()
    .replace(/cmdorctrl/g, 'ctrl')
    .replace(/cmd/g, 'meta')
    .trim()
    .split(/\s+/)
    .map((part) =>
      part
        .split('+')
        .sort()
        .join('+'),
    )
    .join(' ');
}

function eventKeyToken(e: Pick<KeyboardEvent, 'key' | 'code' | 'keyCode'>): string {
  const code = e.code ?? '';
  const key = e.key ?? '';
  // Ctrl+Space under CJK IMEs often reports key="Process" / "" / "Unidentified"
  // while code/keyCode still identify the space bar.
  if (code === 'Space' || key === ' ' || key === 'Spacebar' || key === 'Space' || e.keyCode === 32) {
    return 'space';
  }
  if (
    code === 'Period' ||
    code === 'NumpadDecimal' ||
    key === '.' ||
    key === '。' ||
    key === '．' ||
    key === 'Decimal'
  ) {
    return '.';
  }
  if ((key === 'Process' || key === 'Unidentified' || key === '') && code) {
    if (code === 'Space') return 'space';
    if (code === 'Period' || code === 'NumpadDecimal') return '.';
    if (code === 'KeyJ') return 'j';
    if (code.startsWith('Key') && code.length === 4) return code.slice(3).toLowerCase();
  }
  return key.toLowerCase();
}

/** Ctrl+Space / Ctrl+. / Ctrl+J / Ctrl+Shift+Space — layout- and IME-tolerant. */
export function isInlineCompleteHotkey(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'keyCode' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const token = eventKeyToken(e);
  if (token === 'j') return !e.shiftKey;
  if (token === '.') return !e.shiftKey;
  if (token === 'space') return true;
  return false;
}

/** Build a canonical chord from a KeyboardEvent, e.g. 'ctrl+space', '.+ctrl'. */
export function eventToKey(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'keyCode' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): string {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('ctrl');
  if (e.metaKey) parts.push('meta');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey) parts.push('shift');
  const token = eventKeyToken(e);
  if (token) parts.push(token);
  return parts.sort().join('+');
}
