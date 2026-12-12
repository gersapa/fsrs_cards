import { describe, expect, it } from "vitest";

import { normalizePastedDollarMath } from "../src/media/pastedMath";

describe("normalizePastedDollarMath", () => {
  it("converts clear inline math to the renderer's backslash delimiters", () => {
    expect(normalizePastedDollarMath("The value is $x^2$.")).toBe(
      "The value is \\(x^2\\).",
    );
    expect(normalizePastedDollarMath("$H_2O$ and $E = mc^2$")).toBe(
      "\\(H_2O\\) and \\(E = mc^2\\)",
    );
    expect(normalizePastedDollarMath("$a+b$")).toBe("\\(a+b\\)");
    expect(normalizePastedDollarMath("$x$")).toBe("\\(x\\)");
  });

  it("leaves currency-like content alone", () => {
    expect(normalizePastedDollarMath("It costs $5 and $10.")).toBe(
      "It costs $5 and $10.",
    );
    expect(normalizePastedDollarMath("$100$")).toBe("$100$");
    expect(normalizePastedDollarMath("$5-$10")).toBe("$5-$10");
    expect(normalizePastedDollarMath("$US and $CA")).toBe("$US and $CA");
  });

  it("does not touch display math or escaped dollars", () => {
    expect(normalizePastedDollarMath("$$\\frac{a}{b}$$")).toBe(
      "$$\\frac{a}{b}$$",
    );
    expect(normalizePastedDollarMath("A literal \\$x$ stays.")).toBe(
      "A literal \\$x$ stays.",
    );
  });

  it("protects inline code and fenced code", () => {
    expect(normalizePastedDollarMath("Use `$x^2$` here.")).toBe(
      "Use `$x^2$` here.",
    );
    expect(
      normalizePastedDollarMath("```\n$x^2$\n```\nOutside $y^2$"),
    ).toBe("```\n$x^2$\n```\nOutside \\(y^2\\)");
  });
});
