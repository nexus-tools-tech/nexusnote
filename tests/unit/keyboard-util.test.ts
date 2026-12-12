import { describe, expect, it } from 'vitest';
import { eventToKey, isInlineCompleteHotkey, normalizeShortcut } from '../../apps/desktop/src/lib/commands/keyboard-util';

function chord(
  partial: Partial<Pick<KeyboardEvent, 'key' | 'code' | 'keyCode' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>>,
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

describe('keyboard-util', () => {
  it('matches Ctrl+Space whether key is a space, Space, or IME Process', () => {
    const expected = normalizeShortcut('Ctrl+Space');
    expect(eventToKey(chord({ ctrlKey: true, key: ' ', code: 'Space' }))).toBe(expected);
    expect(eventToKey(chord({ ctrlKey: true, key: 'Space', code: 'Space' }))).toBe(expected);
    expect(eventToKey(chord({ ctrlKey: true, key: 'Process', code: 'Space' }))).toBe(expected);
    expect(eventToKey(chord({ ctrlKey: true, key: 'Unidentified', code: 'Space' }))).toBe(expected);
    expect(eventToKey(chord({ ctrlKey: true, key: '', code: 'Space' }))).toBe(expected);
    expect(eventToKey(chord({ ctrlKey: true, key: 'Process', keyCode: 32 }))).toBe(expected);
  });

  it('matches Ctrl+. after sort so the editor allow-list can include it', () => {
    const expected = normalizeShortcut('Ctrl+.');
    expect(expected).toBe('.+ctrl');
    expect(eventToKey(chord({ ctrlKey: true, key: '.', code: 'Period' }))).toBe(expected);
    expect(eventToKey(chord({ ctrlKey: true, key: 'Process', code: 'Period' }))).toBe(expected);
    expect(eventToKey(chord({ ctrlKey: true, key: '。', code: 'Period' }))).toBe(expected);
  });

  it('treats Ctrl+Space / Ctrl+. / Ctrl+J as inline-complete hotkeys even under IME key names', () => {
    expect(isInlineCompleteHotkey(chord({ ctrlKey: true, key: 'Process', code: 'Space' }))).toBe(true);
    expect(isInlineCompleteHotkey(chord({ ctrlKey: true, key: '。', code: 'Period' }))).toBe(true);
    expect(isInlineCompleteHotkey(chord({ ctrlKey: true, key: 'j', code: 'KeyJ' }))).toBe(true);
    expect(isInlineCompleteHotkey(chord({ ctrlKey: true, shiftKey: true, key: ' ', code: 'Space' }))).toBe(
      true,
    );
    expect(isInlineCompleteHotkey(chord({ ctrlKey: true, key: 'k', code: 'KeyK' }))).toBe(false);
  });
});
