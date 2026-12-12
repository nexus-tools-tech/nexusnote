import { describe, expect, it } from 'vitest';
import { computeFitWidthZoom } from '../../packages/handlers/src/pdf/pdfZoom';

describe('computeFitWidthZoom', () => {
  it('fits page width inside viewport with margin', () => {
    expect(computeFitWidthZoom(1000, 1200, 48)).toBeCloseTo((1000 - 48) / 1200, 5);
  });

  it('clamps to minimum zoom', () => {
    expect(computeFitWidthZoom(100, 5000, 48)).toBe(0.25);
  });

  it('returns 1 for invalid dimensions', () => {
    expect(computeFitWidthZoom(0, 800)).toBe(1);
    expect(computeFitWidthZoom(800, 0)).toBe(1);
  });
});
