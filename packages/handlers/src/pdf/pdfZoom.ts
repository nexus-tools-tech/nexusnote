/** Zoom so a rendered page bitmap fits the scroll viewport width. */
export function computeFitWidthZoom(
  viewportWidth: number,
  pagePixelWidth: number,
  margin = 48,
): number {
  if (viewportWidth <= 0 || pagePixelWidth <= 0) return 1;
  const inner = Math.max(0, viewportWidth - margin);
  return Math.max(0.25, Math.min(4, inner / pagePixelWidth));
}
