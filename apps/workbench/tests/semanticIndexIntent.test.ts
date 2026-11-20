import { describe, expect, it } from "vitest";

import {
  setPendingSemanticIndexIntent,
  takePendingSemanticIndexIntent,
} from "../src/shell/semanticIndexIntent";

describe("semantic index intent", () => {
  it("delivers one request and then clears", () => {
    setPendingSemanticIndexIntent();
    expect(takePendingSemanticIndexIntent()).toBe(true);
    expect(takePendingSemanticIndexIntent()).toBe(false);
  });
});
