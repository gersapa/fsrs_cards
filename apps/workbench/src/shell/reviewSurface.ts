/**
 * Whether a Review pane is currently showing a repetition.
 *
 * The Review panel owns the card and queue state; the shell's global Ctrl/Cmd+L
 * handler needs to know whether focusing Review should resume the card already
 * on screen or start the last Overview scope. One Review pane is assumed, as
 * `reviewScope` already assumes.
 */

let live = false;

export function setReviewLive(value: boolean): void {
  live = value;
}

export function isReviewLive(): boolean {
  return live;
}
