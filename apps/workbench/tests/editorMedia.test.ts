import { describe, expect, it } from "vitest";

import {
  applyTextInsertion,
  captureTextInsertion,
  joinMediaMarkdown,
  MAX_MEDIA_BYTES,
  mediaAltFromName,
  mediaMarkdown,
  mediaRejectionHint,
  pickMediaFiles,
  stripMediaReferences,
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

describe("text insertion", () => {
  it("captures the live selection", () => {
    expect(
      captureTextInsertion({ selectionStart: 2, selectionEnd: 5 }, "abcdef"),
    ).toEqual({ start: 2, end: 5, snapshot: "abcdef" });
  });

  it("falls back to the end without an element", () => {
    expect(captureTextInsertion(null, "abc")).toEqual({
      start: 3,
      end: 3,
      snapshot: "abc",
    });
    expect(captureTextInsertion(undefined, "abc")).toEqual({
      start: 3,
      end: 3,
      snapshot: "abc",
    });
  });

  it("splices at the captured selection and reports the caret", () => {
    expect(
      applyTextInsertion(
        "abcdef",
        { start: 2, end: 4, snapshot: "abcdef" },
        "XY",
      ),
    ).toEqual({ value: "abXYef", caret: 4 });
  });

  it("inserts at a collapsed caret", () => {
    expect(
      applyTextInsertion("ab", { start: 1, end: 1, snapshot: "ab" }, "!"),
    ).toEqual({ value: "a!b", caret: 2 });
  });

  it("appends when the field changed during the upload", () => {
    expect(
      applyTextInsertion("abc!", { start: 1, end: 2, snapshot: "abc" }, "X"),
    ).toEqual({ value: "abc!\n\nX", caret: 7 });
  });

  it("does not double the separator after a newline", () => {
    expect(
      applyTextInsertion("abc\n", { start: 1, end: 2, snapshot: "abc" }, "X"),
    ).toEqual({ value: "abc\nX", caret: 5 });
  });

  it("clamps out-of-range selections", () => {
    expect(
      applyTextInsertion("abc", { start: 10, end: 12, snapshot: "abc" }, "X"),
    ).toEqual({ value: "abcX", caret: 4 });
    expect(
      applyTextInsertion("abc", { start: -2, end: -1, snapshot: "abc" }, "X"),
    ).toEqual({ value: "Xabc", caret: 1 });
  });
});

describe("stripping media references", () => {
  it("removes Markdown references and collapses spaces", () => {
    expect(
      stripMediaReferences(
        "See ![a](media:id-1) and ![b](media:id-2)!",
      ),
    ).toBe("See and !");
  });

  it("removes raw media images", () => {
    expect(
      stripMediaReferences('A <img src="media:id-1" alt="x"> B'),
    ).toBe("A B");
  });

  it("keeps plain prose and newlines", () => {
    expect(stripMediaReferences("  plain\nprose  ")).toBe("plain\nprose");
  });
});
