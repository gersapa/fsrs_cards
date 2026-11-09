import { describe, expect, it } from "vitest";

import {
  joinMediaMarkdown,
  MAX_MEDIA_BYTES,
  mediaAltFromName,
  mediaMarkdown,
  mediaRejectionHint,
  pickMediaFiles,
} from "../src/media/editorMedia";

function file(name: string, type: string, size = 4): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("editorMedia", () => {
  it("accepts the supported image types within the size cap", () => {
    const { accepted, rejected } = pickMediaFiles([
      file("a.png", "image/png"),
      file("b.jpg", "image/jpeg"),
      file("c.webp", "image/webp"),
      file("d.gif", "image/gif"),
      file("big.png", "image/png", MAX_MEDIA_BYTES + 1),
      file("empty.png", "image/png", 0),
    ]);
    expect(accepted.map((entry) => entry.name)).toEqual([
      "a.png",
      "b.jpg",
      "c.webp",
    ]);
    expect(rejected).toHaveLength(3);
    expect(mediaRejectionHint(rejected)).toContain("PNG, JPEG, or WebP");
  });

  it("normalizes the alt text from the file name", () => {
    expect(mediaAltFromName("C:\\pictures\\holiday.jpg")).toBe("holiday");
    expect(mediaAltFromName("a\nb.png")).toBe("ab");
    expect(mediaAltFromName(".png")).toBe("image");
  });

  it("builds and joins Markdown references", () => {
    expect(mediaMarkdown("alt", "id")).toBe("![alt](media:id)");
    expect(
      joinMediaMarkdown([
        { alt: "one", mediaId: "id-1" },
        { alt: "two", mediaId: "id-2" },
      ]),
    ).toBe("![one](media:id-1)\n\n![two](media:id-2)");
  });
});
