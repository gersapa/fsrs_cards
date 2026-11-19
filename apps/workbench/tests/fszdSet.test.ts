import { describe, expect, it } from "vitest";

import type { FszInspectOut } from "@fsrs-cards/api-client";

import {
  aggregateFszdInspects,
  detectFszdSelection,
  parseFszdSetManifest,
} from "../src/panels/transfer/fszdSet";

function manifest(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: "fsrs-cards-archive-set",
    format_version: 1,
    archive_name: "Cardiology",
    mode: "full",
    part_size: 1024,
    part_count: 2,
    parts: [
      { name: "fs01.fszd", size: 10, sha256: "a".repeat(64), notes: 2 },
      { name: "fs02.fszd", size: 20, sha256: "b".repeat(64), notes: 3 },
    ],
    total_notes: 5,
    ...overrides,
  });
}

function preview(notes: number): FszInspectOut {
  return {
    format: "fszd",
    format_version: 1,
    schema_version: 45,
    exported_at: "2026-11-18T00:00:00+00:00",
    mode: "full",
    kind: "deck",
    scope: { kind: "deck", deck_id: "deck-1" },
    counts: { notes, cards: notes, review_logs: 0 },
    media_included: true,
    media_count: 1,
    media_bytes: 10,
    container_size: 100,
    can_restore: true,
    sections: [],
    notes_preview: [
      { note_type: "basic", deck: "Cardiology", first_field: "Q", tags: [] },
    ],
    warnings: [],
  };
}

describe("fszd set", () => {
  it("parses a valid set manifest", () => {
    const parsed = parseFszdSetManifest(manifest());
    expect(parsed.part_count).toBe(2);
    expect(parsed.parts.map((part) => part.name)).toEqual([
      "fs01.fszd",
      "fs02.fszd",
    ]);
  });

  it("rejects a wrong format, version, or duplicate part", () => {
    expect(() =>
      parseFszdSetManifest(manifest({ format: "other" })),
    ).toThrow(/not a deck archive set/);
    expect(() =>
      parseFszdSetManifest(manifest({ format_version: 2 })),
    ).toThrow(/Unsupported/);
    expect(() =>
      parseFszdSetManifest(
        manifest({
          parts: [
            { name: "fs01.fszd", size: 10 },
            { name: "fs01.fszd", size: 20 },
          ],
          part_count: 2,
          total_notes: undefined,
        }),
      ),
    ).toThrow(/more than once/);
  });

  it("detects a set and keeps manifest order", async () => {
    const manifestFile = new File([manifest()], "cardiology.fszd-set.json");
    const part2 = new File(["b".repeat(20)], "fs02.fszd");
    const part1 = new File(["a".repeat(10)], "fs01.fszd");
    const selection = await detectFszdSelection([
      part2,
      manifestFile,
      part1,
    ]);
    expect(selection.kind).toBe("set");
    if (selection.kind !== "set") {
      return;
    }
    expect(selection.errors).toEqual([]);
    expect(selection.parts.map((file) => file.name)).toEqual([
      "fs01.fszd",
      "fs02.fszd",
    ]);
  });

  it("reports missing parts and size mismatches", async () => {
    const manifestFile = new File([manifest()], "cardiology.fszd-set.json");
    const wrong = new File(["a".repeat(9)], "fs01.fszd");
    const selection = await detectFszdSelection([manifestFile, wrong]);
    expect(selection.kind).toBe("set");
    if (selection.kind !== "set") {
      return;
    }
    expect(selection.errors.join(" ")).toMatch(/fs02\.fszd/);
    expect(selection.errors.join(" ")).toMatch(/expects 10/);
  });

  it("aggregates part inspections", () => {
    const aggregate = aggregateFszdInspects([
      { file: new File([""], "fs01.fszd"), preview: preview(2) },
      { file: new File([""], "fs02.fszd"), preview: preview(3) },
    ]);
    expect(aggregate.preview.counts?.notes).toBe(5);
    expect(aggregate.preview.media_count).toBe(2);
    expect(aggregate.parts).toHaveLength(2);
    expect(aggregate.errors).toEqual([]);
  });
});
