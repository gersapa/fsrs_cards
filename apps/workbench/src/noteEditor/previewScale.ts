/**
 * Uniform scale for the Note editor Preview window.
 *
 * The window is capped at 60% of the workbench width and height; a card that
 * is wider or taller than the available body is scaled down to fit whole. The
 * scale never grows past 1.
 */
export function fitPreviewScale(
  viewportWidth: number,
  viewportHeight: number,
  contentWidth: number,
  contentHeight: number,
): number {
  if (
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    contentWidth <= 0 ||
    contentHeight <= 0
  ) {
    return 1;
  }
  return Math.min(
    1,
    viewportWidth / contentWidth,
    viewportHeight / contentHeight,
  );
}
