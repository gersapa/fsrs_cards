import { describe, expect, it } from "vitest";

import { togglePresentation } from "../src/panels/review/reviewPresentation";

describe("review presentation", () => {
  it("toggles a mode off and switches between the two modes", () => {
    expect(togglePresentation("normal", "focus")).toBe("focus");
    expect(togglePresentation("normal", "theater")).toBe("theater");
    expect(togglePresentation("focus", "focus")).toBe("normal");
    expect(togglePresentation("theater", "theater")).toBe("normal");
    expect(togglePresentation("focus", "theater")).toBe("theater");
    expect(togglePresentation("theater", "focus")).toBe("focus");
  });
});
