import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FLAG_CLICK_DELAY_MS,
  createFlagGesture,
} from "../src/shell/flagGesture";

function harness() {
  const actions: string[] = [];
  const gesture = createFlagGesture({
    onToggle: () => actions.push("toggle"),
    onOpenPalette: () => actions.push("palette"),
  });
  return { actions, gesture };
}

describe("flag click gesture", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for the double-click window before toggling", () => {
    vi.useFakeTimers();
    const { actions, gesture } = harness();

    gesture.click(1);
    expect(actions).toEqual([]);

    vi.advanceTimersByTime(FLAG_CLICK_DELAY_MS - 1);
    expect(actions).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(actions).toEqual(["toggle"]);
  });

  it("opens the palette instead of toggling on a double click", () => {
    vi.useFakeTimers();
    const { actions, gesture } = harness();

    gesture.click(1);
    gesture.click(2);
    vi.advanceTimersByTime(FLAG_CLICK_DELAY_MS * 2);

    expect(actions).toEqual(["palette"]);
  });

  it("treats a second click with detail 1 as part of the double click", () => {
    vi.useFakeTimers();
    const { actions, gesture } = harness();

    gesture.click(1);
    gesture.click(1);
    vi.advanceTimersByTime(FLAG_CLICK_DELAY_MS * 2);

    expect(actions).toEqual(["palette"]);
  });

  it("toggles immediately for a keyboard-generated click", () => {
    vi.useFakeTimers();
    const { actions, gesture } = harness();

    gesture.click(0);

    expect(actions).toEqual(["toggle"]);
  });

  it("cancels a pending toggle", () => {
    vi.useFakeTimers();
    const { actions, gesture } = harness();

    gesture.click(1);
    gesture.cancel();
    vi.advanceTimersByTime(FLAG_CLICK_DELAY_MS * 2);

    expect(actions).toEqual([]);
  });

  it("ignores clicks after being disposed", () => {
    vi.useFakeTimers();
    const { actions, gesture } = harness();

    gesture.click(1);
    gesture.dispose();
    gesture.click(0);
    vi.advanceTimersByTime(FLAG_CLICK_DELAY_MS * 2);

    expect(actions).toEqual([]);
  });

  it("starts a new gesture after a completed single click", () => {
    vi.useFakeTimers();
    const { actions, gesture } = harness();

    gesture.click(1);
    vi.advanceTimersByTime(FLAG_CLICK_DELAY_MS);
    gesture.click(1);
    vi.advanceTimersByTime(FLAG_CLICK_DELAY_MS);

    expect(actions).toEqual(["toggle", "toggle"]);
  });
});
