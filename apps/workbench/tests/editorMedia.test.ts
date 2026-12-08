import { describe, expect, it } from "vitest";

import {
  applyTextInsertion,
  captureTextInsertion,
  isSupportedImageFile,
  joinMediaMarkdown,
  MAX_AUDIO_BYTES,
  MAX_MEDIA_BYTES,
  MAX_VIDEO_BYTES,
  mediaAltFromName,
  mediaKindForFile,
  mediaLinkMarkdown,
  mediaLinkText,
  mediaMarkdown,
  mediaRejectionHint,
  normalizeMediaMime,
  pickMediaFiles,
  stripMediaReferences,
  trimSelectionWhitespace,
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
      file("diagram.svg", "image/svg+xml"),
      file("d.gif", "image/gif"),
      file("big.png", "image/png", MAX_MEDIA_BYTES + 1),
      file("empty.png", "image/png", 0),
    ]);
    expect(accepted.map((entry) => entry.name)).toEqual([
      "a.png",
      "b.jpg",
      "c.webp",
      "diagram.svg",
    ]);
    expect(rejected).toHaveLength(3);
    expect(mediaRejectionHint(rejected)).toContain(
      "PNG, JPEG, WebP, or SVG",
    );
  });

  it("accepts video and audio types with their own size caps", () => {
    const { accepted, rejected } = pickMediaFiles([
      file("clip.mp4", "video/mp4"),
      file("voice.mp3", "audio/mpeg"),
      file("song.m4a", "audio/x-m4a"),
      file("mystery.bin", ""),
      file("big.mp4", "video/mp4", MAX_VIDEO_BYTES + 1),
      file("big.mp3", "audio/mpeg", MAX_AUDIO_BYTES + 1),
    ]);
    expect(accepted.map((entry) => entry.name)).toEqual([
      "clip.mp4",
      "voice.mp3",
      "song.m4a",
    ]);
    expect(rejected).toHaveLength(3);
    const hint = mediaRejectionHint(rejected);
    expect(hint).toContain("MP4");
    expect(hint).toContain("FLAC");
  });

  it("normalizes vendor aliases and extension fallbacks", () => {
    expect(normalizeMediaMime(file("a.m4a", "audio/x-m4a"))).toBe("audio/mp4");
    expect(normalizeMediaMime(file("a.wav", "audio/x-wav"))).toBe("audio/wav");
    expect(normalizeMediaMime(file("a.flac", ""))).toBe("audio/flac");
    expect(normalizeMediaMime(file("a.svg", ""))).toBe("image/svg+xml");
    expect(mediaKindForFile(file("a.svg", "image/svg+xml"))).toBe("image");
    expect(mediaKindForFile(file("a.mp4", ""))).toBe("video");
    expect(mediaKindForFile(file("a.ogg", "application/ogg"))).toBe("audio");
    expect(mediaKindForFile(file("a.txt", "text/plain"))).toBeNull();
  });

  it("keeps the Image Occlusion picker image-only", () => {
    const { accepted } = pickMediaFiles(
      [file("a.mp4", "video/mp4"), file("a.mp3", "audio/mpeg"), file("a.png", "image/png")],
      { allowVideo: false, allowAudio: false },
    );
    expect(accepted.map((entry) => entry.name)).toEqual(["a.png"]);
    expect(isSupportedImageFile(file("a.mp4", "video/mp4"))).toBe(false);
    expect(isSupportedImageFile(file("a.png", "image/png"))).toBe(true);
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

  it("builds one embed for an existing library video or audio item", () => {
    expect(mediaAltFromName("clip [1].mp4")).toBe("clip 1");
    expect(mediaMarkdown(mediaAltFromName("clip [1].mp4"), "id")).toBe(
      "![clip 1](media:id)",
    );
    expect(mediaMarkdown(mediaAltFromName("lecture.m4a"), "id-2")).toBe(
      "![lecture](media:id-2)",
    );
  });

  it("builds a link whose text stays on the card face", () => {
    expect(mediaLinkMarkdown("see this", "id")).toBe(
      "[see this](media:id)",
    );
    expect(mediaLinkMarkdown("   ", "id")).toBe("[image](media:id)");
  });

  it("keeps link text on one line and escapes link brackets", () => {
    expect(mediaLinkText("  one\n two\tthree  ")).toBe("one two three");
    expect(mediaLinkText("[a] \\ b")).toBe("\\[a\\] \\\\ b");
    expect(mediaLinkText("**bold** and <i>tag</i>")).toBe(
      "\\*\\*bold\\*\\* and \\<i\\>tag\\</i\\>",
    );
    expect(mediaLinkMarkdown("[see]\nthis", "id")).toBe(
      "[\\[see\\] this](media:id)",
    );
  });
});

describe("selection whitespace", () => {
  it("drops a double-click's trailing space from the replaced range", () => {
    expect(trimSelectionWhitespace("one word next", 4, 9)).toEqual({
      start: 4,
      end: 8,
    });
  });

  it("trims both ends and keeps internal spaces", () => {
    expect(trimSelectionWhitespace("  two words  ", 0, 13)).toEqual({
      start: 2,
      end: 11,
    });
  });

  it("collapses an all-whitespace selection to its start", () => {
    expect(trimSelectionWhitespace("a   b", 1, 4)).toEqual({
      start: 1,
      end: 1,
    });
  });

  it("clamps out-of-range bounds", () => {
    expect(trimSelectionWhitespace("abc", -2, 99)).toEqual({
      start: 0,
      end: 3,
    });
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

  it("keeps the text of a media link", () => {
    expect(
      stripMediaReferences(
        "See [the diagram](media:id-1) and ![photo](media:id-2).",
      ),
    ).toBe("See the diagram and .");
  });

  it("keeps plain prose and newlines", () => {
    expect(stripMediaReferences("  plain\nprose  ")).toBe("plain\nprose");
  });
});
