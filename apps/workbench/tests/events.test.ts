import { describe, expect, it, vi } from "vitest";

import { WorkbenchEventBus } from "../src/shell/events";

describe("WorkbenchEventBus", () => {
  it("keeps delivering after a handler throws", () => {
    const bus = new WorkbenchEventBus();
    const second = vi.fn();
    bus.on("session.paused", () => {
      throw new Error("boom");
    });
    bus.on("session.paused", second);

    expect(() => bus.emit("session.paused", { sessionId: "s1" })).not.toThrow();
    expect(second).toHaveBeenCalledWith({ sessionId: "s1" });
  });

  it("swallows a rejected async handler", async () => {
    const bus = new WorkbenchEventBus();
    bus.on("session.paused", async () => {
      throw new Error("async boom");
    });

    expect(() => bus.emit("session.paused", { sessionId: "s1" })).not.toThrow();
    await Promise.resolve();
  });
});
