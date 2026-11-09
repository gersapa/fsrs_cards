import { describe, expect, it } from "vitest";

import {
  isMediaUrl,
  mediaIdFromUrl,
  mediaUrl,
} from "../src/media/mediaSource";

const ID = "018f0000-0000-7000-8000-000000000001";

describe("mediaSource", () => {
  it("parses canonical media references case-insensitively", () => {
    expect(mediaIdFromUrl(`media:${ID}`)).toBe(ID);
    expect(mediaIdFromUrl(`MEDIA:${ID.toUpperCase()}`)).toBe(ID);
    expect(isMediaUrl(`media:${ID}`)).toBe(true);
    expect(mediaUrl(ID)).toBe(`media:${ID}`);
  });

  it("rejects non-references and non-canonical UUIDs", () => {
    expect(mediaIdFromUrl("media:not-a-uuid")).toBeNull();
    expect(mediaIdFromUrl(`media:${ID}/extra`)).toBeNull();
    expect(mediaIdFromUrl(`media:${ID}?x=1`)).toBeNull();
    expect(mediaIdFromUrl(`media://${ID}`)).toBeNull();
    expect(mediaIdFromUrl("https://example.com/a.png")).toBeNull();
    expect(isMediaUrl("javascript:alert(1)")).toBe(false);
    expect(isMediaUrl("data:image/png;base64,abc")).toBe(false);
  });
});
