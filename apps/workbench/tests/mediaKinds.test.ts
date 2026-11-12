import { describe, expect, it } from "vitest";

import { mediaKindFromMime } from "../src/media/MediaContext";

describe("mediaKindFromMime", () => {
  it("derives the player kind from the canonical media type", () => {
    expect(mediaKindFromMime("image/png")).toBe("image");
    expect(mediaKindFromMime("video/mp4")).toBe("video");
    expect(mediaKindFromMime("audio/mpeg")).toBe("audio");
    expect(mediaKindFromMime("audio/flac")).toBe("audio");
    expect(mediaKindFromMime("application/pdf")).toBe("other");
    expect(mediaKindFromMime("")).toBe("other");
  });
});
