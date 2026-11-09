/**
 * Single-click / double-click arbitration for the flag button.
 *
 * A single click must wait long enough to know that a second click is not
 * coming. The delay is kept here (rather than in the component) so the
 * behaviour is deterministic and unit-testable.
 */

export const FLAG_CLICK_DELAY_MS = 250;

type TimerHandle = ReturnType<typeof setTimeout>;

export interface FlagGestureOptions {
  onToggle: () => void;
  onOpenPalette: () => void;
  delayMs?: number;
  setTimeoutFn?: (callback: () => void, ms: number) => TimerHandle;
  clearTimeoutFn?: (handle: TimerHandle) => void;
}

export interface FlagGesture {
  /**
   * Feed a click. `detail <= 0` (a keyboard-generated click) toggles
   * immediately; `detail > 1` or a click while one is pending opens the
   * palette instead.
   */
  click: (detail?: number) => void;
  /** Drop a pending single click without running it. */
  cancel: () => void;
  /** Drop pending work; later clicks are ignored. */
  dispose: () => void;
}

export function createFlagGesture(options: FlagGestureOptions): FlagGesture {
  const delayMs = options.delayMs ?? FLAG_CLICK_DELAY_MS;
  const setTimer =
    options.setTimeoutFn ??
    ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms));
  const clearTimer =
    options.clearTimeoutFn ??
    ((handle: TimerHandle) => globalThis.clearTimeout(handle));

  let pending: TimerHandle | null = null;
  let disposed = false;

  function cancel() {
    if (pending !== null) {
      clearTimer(pending);
      pending = null;
    }
  }

  function click(detail = 1) {
    if (disposed) {
      return;
    }
    if (detail <= 0) {
      cancel();
      options.onToggle();
      return;
    }
    if (detail > 1 || pending !== null) {
      cancel();
      options.onOpenPalette();
      return;
    }
    pending = setTimer(() => {
      pending = null;
      options.onToggle();
    }, delayMs);
  }

  return {
    click,
    cancel,
    dispose() {
      cancel();
      disposed = true;
    },
  };
}
