import { describe, expect, it } from "vitest";

import { createFloatingWindowStack } from "../src/shell/floatingWindowStack";

describe("floating window Escape stack", () => {
  it("makes only the most recently opened window in a document the Escape target", () => {
    const stack = createFloatingWindowStack<string>();
    const first = stack.register("doc", () => undefined);
    const second = stack.register("doc", () => undefined);

    expect(first.isTop()).toBe(false);
    expect(second.isTop()).toBe(true);

    second.remove();
    expect(first.isTop()).toBe(true);
  });

  it("brings a clicked older window back to the top", () => {
    const stack = createFloatingWindowStack<string>();
    const first = stack.register("doc", () => undefined);
    const second = stack.register("doc", () => undefined);

    first.bringToFront();
    expect(first.isTop()).toBe(true);
    expect(second.isTop()).toBe(false);

    second.bringToFront();
    expect(second.isTop()).toBe(true);
  });

  it("keeps documents independent and ignores removed entries", () => {
    const stack = createFloatingWindowStack<string>();
    const main = stack.register("main", () => undefined);
    const popout = stack.register("popout", () => undefined);

    expect(main.isTop()).toBe(true);
    expect(popout.isTop()).toBe(true);

    main.remove();
    main.remove();
    expect(main.isTop()).toBe(false);
    expect(popout.isTop()).toBe(true);
  });
});
