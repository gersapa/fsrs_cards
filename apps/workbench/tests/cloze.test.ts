import { describe, expect, it } from "vitest";

import { clozeAnswer, clozeQuestion } from "../src/noteTypes/preview";

describe("cloze hints", () => {
  it("shows the hint on the question and the text on the answer", () => {
    const text = "The {{c1::capital::city}} is Paris";
    expect(clozeQuestion(text, 1)).toBe("The [city] is Paris");
    expect(clozeAnswer(text)).toBe("The capital is Paris");
  });

  it("keeps the plain placeholder when there is no hint", () => {
    expect(clozeQuestion("The {{c1::capital}} is Paris", 1)).toBe(
      "The [...] is Paris",
    );
  });
});
