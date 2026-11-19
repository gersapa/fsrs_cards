import { describe, expect, it } from "vitest";

import type { FszcInspectOut } from "@fsrs-cards/api-client";

import {
  aggregateInspects,
  detectFszcSelection,
  formatFileSize,
  parseFszcSetManifest,
} from "../src/panels/transfer/fszcSet";

const SET_SHA = "a".repeat(64);
const PART_SHA = "b".repeat(64);

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    format: "fsrs-cards-container-set",
    format_version: 1,
    container_name: "uworld",
    part_size: 4_000_000_000,
    part_count: 2,
    total_records: 3,
    total_media: 2,
    total_bytes: 300,
    parts: [
      {
        name: "fs01.fszc",
        size: 100,
        sha256: SET_SHA,
        record_count: 2,
        media_count: 1,
      },
      {
        name: "fs02.fszc",
        size: 200,
        sha256: PART_SHA,
        record_count: 1,
        media_count: 1,
      },
    ],
    ...overrides,
  };
}

function file(name: string, bytes: number | string): File {
  const data = typeof bytes === "string" ? bytes : "x".repeat(bytes);
  return new File([data], name, { type: "application/octet-stream" });
}

function partFile(part: { name: string; size: number }): File {
  return file(part.name, part.size);
}

function preview(overrides: Partial<FszcInspectOut> = {}): FszcInspectOut {
  return {
    format: "fszc",
    format_version: 1,
    container_size: 100,
    record_count: 2,
    media_count: 1,
    media_bytes: 50,
    note_type_hint: "Uworld tests",
    note_type_name: "Uworld tests",
    note_type_fields: ["front", "choice_1"],
    matched_note_type_key: "uworld",
    qbank_id: "uworld_step1",
    year: "2026",
    deck_path: null,
    records_without_source: 0,
    field_names: ["front", "choice_1"],
    note_types: [
      {
        key: "uworld",
        name: "Uworld tests",
        fields: ["front", "choice_1"],
        is_builtin: false,
        matches_hint: true,
      },
    ],
    warnings: [],
    errors: [],
    samples: [],
    ...overrides,
  };
}

describe("parseFszcSetManifest", () => {
  it("parses a valid set manifest", () => {
    const parsed = parseFszcSetManifest(JSON.stringify(manifest()));
    expect(parsed.container_name).toBe("uworld");
    expect(parsed.parts.map((part) => part.name)).toEqual([
      "fs01.fszc",
      "fs02.fszc",
    ]);
    expect(parsed.part_count).toBe(2);
  });

  it("rejects a newer version and a wrong format", () => {
    expect(() =>
      parseFszcSetManifest(JSON.stringify(manifest({ format_version: 2 }))),
    ).toThrow(/newer version/);
    expect(() =>
      parseFszcSetManifest(JSON.stringify(manifest({ format: "other" }))),
    ).toThrow(/not an FSZC set manifest/);
  });

  it("rejects duplicate parts, bad hashes, sizes, and totals", () => {
    expect(() =>
      parseFszcSetManifest(
        JSON.stringify(
          manifest({
            parts: [
              { name: "fs01.fszc", size: 10, sha256: SET_SHA },
              { name: "fs01.fszc", size: 10, sha256: SET_SHA },
            ],
          }),
        ),
      ),
    ).toThrow(/more than once/);
    expect(() =>
      parseFszcSetManifest(
        JSON.stringify(
          manifest({
            parts: [{ name: "fs01.fszc", size: 10, sha256: "nope" }],
          }),
        ),
      ),
    ).toThrow(/SHA-256/);
    expect(() =>
      parseFszcSetManifest(
        JSON.stringify(
          manifest({
            parts: [{ name: "fs01.fszc", size: 0, sha256: SET_SHA }],
            part_count: 1,
            total_records: undefined,
            total_media: undefined,
            total_bytes: undefined,
          }),
        ),
      ),
    ).toThrow(/size/);
    expect(() =>
      parseFszcSetManifest(JSON.stringify(manifest({ total_bytes: 1 }))),
    ).toThrow(/total_bytes/);
  });

  it("rejects a manifest over 1 MiB", () => {
    expect(() =>
      parseFszcSetManifest("{}", 1024 * 1024 + 1),
    ).toThrow(/larger than 1 MiB/);
  });
});

describe("detectFszcSelection", () => {
  it("treats a selection without a manifest as independent containers", async () => {
    const selection = await detectFszcSelection([
      file("one.fszc", 10),
      file("notes.txt", 5),
    ]);
    expect(selection.kind).toBe("containers");
    if (selection.kind === "containers") {
      expect(selection.files.map((entry) => entry.name)).toEqual([
        "one.fszc",
      ]);
      expect(selection.warnings[0]).toMatch(/Ignored 1 file/);
    }
  });

  it("orders parts by the manifest, not the selection", async () => {
    const parts = manifest().parts;
    const selection = await detectFszcSelection([
      partFile(parts[1]!),
      file("uworld.fszc-set.json", JSON.stringify(manifest())),
      partFile(parts[0]!),
    ]);
    expect(selection.kind).toBe("set");
    if (selection.kind === "set") {
      expect(selection.parts.map((entry) => entry.name)).toEqual([
        "fs01.fszc",
        "fs02.fszc",
      ]);
      expect(selection.errors).toEqual([]);
    }
  });

  it("blocks missing parts and warns about extras", async () => {
    const parts = manifest().parts;
    const selection = await detectFszcSelection([
      file("uworld.fszc-set.json", JSON.stringify(manifest())),
      partFile(parts[0]!),
      file("other.fszc", 50),
    ]);
    expect(selection.kind).toBe("set");
    if (selection.kind === "set") {
      expect(selection.errors.join(" ")).toMatch(/Missing set part/);
      expect(selection.warnings.join(" ")).toMatch(/Ignored 1 file/);
      expect(selection.extras.map((entry) => entry.name)).toEqual([
        "other.fszc",
      ]);
    }
  });

  it("blocks a size mismatch", async () => {
    const parts = manifest().parts;
    const selection = await detectFszcSelection([
      file("uworld.fszc-set.json", JSON.stringify(manifest())),
      file(parts[0]!.name, 1),
      partFile(parts[1]!),
    ]);
    if (selection.kind === "set") {
      expect(selection.errors.join(" ")).toMatch(/manifest expects/);
    }
  });

  it("rejects more than one manifest", async () => {
    const selection = await detectFszcSelection([
      file("one.fszc-set.json", JSON.stringify(manifest())),
      file("two.fszc-set.json", JSON.stringify(manifest())),
      file("fs01.fszc", 10),
    ]);
    if (selection.kind === "set") {
      expect(selection.manifest).toBeNull();
      expect(selection.errors.join(" ")).toMatch(/only one/);
    }
  });
});

describe("aggregateInspects", () => {
  it("sums counts and labels per-part issues", () => {
    const aggregate = aggregateInspects([
      {
        file: file("fs01.fszc", 10),
        preview: preview({
          warnings: ["unused media"],
          errors: [{ record: 1, code: "bad", message: "bad record" }],
        }),
      },
      {
        file: file("fs02.fszc", 20),
        preview: preview({
          record_count: 3,
          media_count: 2,
          media_bytes: 60,
          field_names: ["front", "explanation"],
          note_type_hint: "Other hint",
        }),
      },
      { file: file("fs03.fszc", 30), error: "missing" },
    ]);
    expect(aggregate.preview.record_count).toBe(5);
    expect(aggregate.preview.media_count).toBe(3);
    expect(aggregate.preview.media_bytes).toBe(110);
    expect(aggregate.preview.container_size).toBe(200);
    expect(aggregate.preview.field_names).toEqual([
      "choice_1",
      "explanation",
      "front",
    ]);
    expect(aggregate.preview.warnings?.join(" ")).toMatch(
      /\[fs01\.fszc\] unused media/,
    );
    expect(aggregate.preview.warnings?.join(" ")).toMatch(
      /different note-type hints/,
    );
    expect(aggregate.preview.errors?.[0]?.message).toContain("[fs01.fszc]");
    expect(aggregate.errors).toEqual(["[fs03.fszc] missing"]);
    expect(aggregate.parts.map((part) => part.state)).toEqual([
      "ok",
      "ok",
      "error",
    ]);
  });
});

describe("formatFileSize", () => {
  it("uses decimal units", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(900)).toBe("900 B");
    expect(formatFileSize(1_500)).toBe("1.5 KB");
    expect(formatFileSize(2_500_000)).toBe("2.5 MB");
    expect(formatFileSize(4_000_000_000)).toBe("4.00 GB");
  });
});
