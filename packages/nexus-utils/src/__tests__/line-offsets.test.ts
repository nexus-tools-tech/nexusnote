import { describe, expect, it } from 'vitest';
import { lineRangeOffsets } from '../line-offsets';

describe('lineRangeOffsets', () => {
  it('maps a single line to its own char range', () => {
    expect(lineRangeOffsets('hello', 1, 1)).toEqual({ from: 0, to: 5 });
  });

  it('maps a multi-line range across lines', () => {
    const text = 'aaa\nbbb\nccc';
    expect(lineRangeOffsets(text, 1, 2)).toEqual({ from: 0, to: 7 });
    expect(lineRangeOffsets(text, 2, 3)).toEqual({ from: 4, to: 11 });
    expect(lineRangeOffsets(text, 3, 3)).toEqual({ from: 8, to: 11 });
  });

  it('clamps out-of-range lines to document bounds', () => {
    const text = 'one\ntwo';
    expect(lineRangeOffsets(text, 0, 99)).toEqual({ from: 0, to: 7 });
    expect(lineRangeOffsets(text, 5, 9)).toEqual({ from: 4, to: 7 });
  });

  it('swaps inverted ranges', () => {
    expect(lineRangeOffsets('a\nb\nc', 3, 2)).toEqual(lineRangeOffsets('a\nb\nc', 2, 3));
  });
});
