import { describe, expect, it } from 'vitest';
import {
  eventToKey,
  normalizeChord,
  normalizeShortcut,
} from '../../apps/desktop/src/lib/commands/keyboard-util';

function chord(
  partial: Partial<
    Pick<KeyboardEvent, 'key' | 'code' | 'keyCode' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>
  >,
): Parameters<typeof eventToKey>[0] {
  return {
    key: '',
    code: '',
    keyCode: 0,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...partial,
  };
}

/**
 * Locks the block-format shortcut wiring (MarkText parity):
 * every format.* registry shortcut must normalize to exactly what the
 * window keydown handler derives from the real KeyboardEvent.
 */
describe('format shortcuts', () => {
  it('direct shortcuts match events (editor allow-list entries)', () => {
    for (const shortcut of ['Ctrl+Shift+P', 'Ctrl+Shift+N', 'Ctrl+Shift+R', 'Ctrl+L']) {
      const expected = normalizeShortcut(shortcut);
      const withShift = shortcut.includes('Shift');
      const key = shortcut.includes('+L')
        ? 'l'
        : shortcut.includes('+P')
          ? 'p'
          : shortcut.includes('+N')
            ? 'n'
            : 'r';
      expect(
        eventToKey(
          chord({ ctrlKey: true, shiftKey: withShift, key, code: `Key${key.toUpperCase()}` }),
        ),
        shortcut,
      ).toBe(expected);
    }
  });

  it('Ctrl+Q chords normalize per-stroke and match events', () => {
    const cases: Array<{ shortcut: string; second: Partial<Parameters<typeof eventToKey>[0]> }> = [
      { shortcut: 'Ctrl+Q 0', second: { key: '0', code: 'Digit0' } },
      { shortcut: 'Ctrl+Q 1', second: { key: '1', code: 'Digit1' } },
      { shortcut: 'Ctrl+Q Q', second: { key: 'q', code: 'KeyQ' } },
      { shortcut: 'Ctrl+Q B', second: { key: 'b', code: 'KeyB' } },
      { shortcut: 'Ctrl+Q O', second: { key: 'o', code: 'KeyO' } },
      { shortcut: 'Ctrl+Q T', second: { key: 't', code: 'KeyT' } },
      { shortcut: 'Ctrl+Q C', second: { key: 'c', code: 'KeyC' } },
      { shortcut: 'Ctrl+Q M', second: { key: 'm', code: 'KeyM' } },
      { shortcut: 'Ctrl+Q H', second: { key: 'h', code: 'KeyH' } },
      { shortcut: 'Ctrl+Q I', second: { key: 'i', code: 'KeyI' } },
      { shortcut: 'Ctrl+Q U', second: { key: 'u', code: 'KeyU' } },
      { shortcut: 'Ctrl+Q R', second: { key: 'r', code: 'KeyR' } },
      { shortcut: 'Ctrl+Q ArrowUp', second: { key: 'ArrowUp', code: 'ArrowUp' } },
      { shortcut: 'Ctrl+Q ArrowDown', second: { key: 'ArrowDown', code: 'ArrowDown' } },
      { shortcut: 'Ctrl+Q Ctrl+D', second: { ctrlKey: true, key: 'd', code: 'KeyD' } },
      { shortcut: 'Ctrl+Q Shift+T', second: { shiftKey: true, key: 'T', code: 'KeyT' } },
    ];
    for (const { shortcut, second } of cases) {
      const normalized = normalizeChord(shortcut);
      const [leader, rest] = normalized.split(' ');
      expect(leader, shortcut).toBe('ctrl+q');
      expect(eventToKey(chord(second)), shortcut).toBe(rest);
    }
  });

  it('format chords do not collide with each other', () => {
    const shortcuts = [
      'Ctrl+Q 0',
      'Ctrl+Q 1',
      'Ctrl+Q 2',
      'Ctrl+Q 3',
      'Ctrl+Q 4',
      'Ctrl+Q 5',
      'Ctrl+Q 6',
      'Ctrl+Q Q',
      'Ctrl+Q B',
      'Ctrl+Q O',
      'Ctrl+Q T',
      'Ctrl+Q C',
      'Ctrl+Q M',
      'Ctrl+Q H',
      'Ctrl+Q I',
      'Ctrl+Q U',
      'Ctrl+Q R',
      'Ctrl+Q ArrowUp',
      'Ctrl+Q ArrowDown',
      'Ctrl+Q Ctrl+D',
      'Ctrl+Q Shift+T',
      'Ctrl+Shift+P',
      'Ctrl+Shift+N',
      'Ctrl+Shift+R',
      'Ctrl+L',
    ];
    const normalized = shortcuts.map((s) =>
      s.includes(' ') ? normalizeChord(s) : normalizeShortcut(s),
    );
    expect(new Set(normalized).size).toBe(shortcuts.length);
  });
});
