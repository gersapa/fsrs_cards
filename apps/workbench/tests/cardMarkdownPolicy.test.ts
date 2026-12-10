import { describe, expect, it } from "vitest";

import {
  cardUrlTransform,
  isLikelyImageLink,
  isSafeCardImageUrl,
  isSafeCardLinkUrl,
  isSafeImageUrl,
  isSafeLinkUrl,
  normalizeExternalUrl,
} from "../src/noteTypes/cardMarkdownPolicy";

const MEDIA = "media:018f0000-0000-7000-8000-000000000001";

describe("cardMarkdownPolicy", () => {
  it("accepts safe link schemes and rejects the rest", () => {
    expect(isSafeLinkUrl("https://example.com")).toBe(true);
    expect(isSafeLinkUrl("http://example.com")).toBe(true);
    expect(isSafeLinkUrl("mailto:user@example.com")).toBe(true);
    expect(isSafeLinkUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeLinkUrl("data:text/html,hi")).toBe(false);
    expect(isSafeLinkUrl("file:///C:/secret")).toBe(false);
    expect(isSafeLinkUrl("relative/path")).toBe(false);
  });

  it("accepts only absolute https images", () => {
    expect(isSafeImageUrl("https://example.com/a.png")).toBe(true);
    expect(isSafeImageUrl("http://example.com/a.png")).toBe(false);
    expect(isSafeImageUrl("data:image/png;base64,abc")).toBe(false);
    expect(isSafeImageUrl("file:///C:/a.png")).toBe(false);
    expect(isSafeImageUrl("a.png")).toBe(false);
  });

  it("allows canonical media references for card images and links", () => {
    expect(isSafeCardImageUrl(MEDIA)).toBe(true);
    expect(isSafeCardImageUrl("https://example.com/a.png")).toBe(true);
    expect(isSafeCardImageUrl("media:not-a-uuid")).toBe(false);
    expect(isSafeCardLinkUrl(MEDIA)).toBe(true);
    expect(isSafeCardLinkUrl("https://example.com")).toBe(true);
    expect(isSafeCardLinkUrl("media:not-a-uuid")).toBe(false);
    expect(cardUrlTransform(MEDIA, "src")).toBe(MEDIA);
    expect(cardUrlTransform("media:not-a-uuid", "src")).toBe("");
    expect(cardUrlTransform(MEDIA, "href")).toBe(MEDIA);
    expect(cardUrlTransform("media:not-a-uuid", "href")).toBe("");
  });

  it("recognizes links that point straight at a picture", () => {
    expect(
      isLikelyImageLink(
        "https://images.openai.com/static-rsc-4/abc?purpose=inline",
      ),
    ).toBe(true);
    expect(isLikelyImageLink("https://example.com/a.png")).toBe(true);
    expect(isLikelyImageLink("https://example.com/a.jpg?size=large")).toBe(
      true,
    );
    expect(isLikelyImageLink("https://example.com/page")).toBe(false);
    expect(isLikelyImageLink("http://example.com/a.png")).toBe(false);
    expect(isLikelyImageLink("mailto:user@example.com")).toBe(false);
  });

  it("normalizes bare domains and rejects unsafe input", () => {
    expect(normalizeExternalUrl("example.com/a", "link")).toBe(
      "https://example.com/a",
    );
    expect(normalizeExternalUrl("javascript:alert(1)", "link")).toBeNull();
    expect(normalizeExternalUrl("http://example.com/a.png", "image")).toBeNull();
    expect(normalizeExternalUrl("  ", "link")).toBeNull();
  });

  it("drops unsafe href and src values in the URL transform", () => {
    expect(cardUrlTransform("https://example.com", "href")).toBe(
      "https://example.com",
    );
    expect(cardUrlTransform("javascript:alert(1)", "href")).toBe("");
    expect(cardUrlTransform("https://example.com/a.png", "src")).toBe(
      "https://example.com/a.png",
    );
    expect(cardUrlTransform("http://example.com/a.png", "src")).toBe("");
  });
});
