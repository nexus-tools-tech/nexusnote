import { describe, expect, it } from 'vitest';
import { applyPanelDelta } from '../../apps/desktop/src/lib/ui/panel-geometry';

describe('applyPanelDelta', () => {
  it('widens a right-edge panel when dragged right', () => {
    expect(applyPanelDelta('right', 240, 50, 180, 480)).toBe(290);
    expect(applyPanelDelta('right', 240, -50, 180, 480)).toBe(190);
  });

  it('narrows a left-edge (right-side) panel when dragged right', () => {
    // Divider between editor and AI panel: dragging right squeezes the panel.
    expect(applyPanelDelta('left', 420, 50, 320, 720)).toBe(370);
    expect(applyPanelDelta('left', 420, -50, 320, 720)).toBe(470);
  });

  it('clamps to min/max on both edges', () => {
    expect(applyPanelDelta('left', 420, 500, 320, 720)).toBe(320);
    expect(applyPanelDelta('left', 420, -500, 320, 720)).toBe(720);
    expect(applyPanelDelta('right', 240, 500, 180, 480)).toBe(480);
    expect(applyPanelDelta('right', 240, -500, 180, 480)).toBe(180);
  });
});
