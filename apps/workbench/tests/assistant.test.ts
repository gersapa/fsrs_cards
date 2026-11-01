import { describe, expect, it } from "vitest";

import { maskApiKey } from "../src/shell/assistant";

describe("maskApiKey", () => {
  it("shows only the last four characters", () => {
    expect(maskApiKey("sk-ant-api03-abcdef1234")).toBe("****1234");
  });

  it("masks short or empty keys completely", () => {
    expect(maskApiKey("abc")).toBe("****");
    expect(maskApiKey("")).toBe("");
  });
});
