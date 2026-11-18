import { describe, expect, it } from "vitest";

import type { MediaListItemOut } from "@fsrs-cards/api-client";

import {
  deleteConfirmation,
  emptyConfirmation,
  mediaActionTargets,
  mediaBinActions,
  purgeConfirmation,
} from "../src/panels/media/mediaBinModel";

function item(
  id: string,
  usage: number,
  deletedAt: string | null = null,
): MediaListItemOut {
  return {
    media_id: id,
    original_name: `${id}.png`,
    description: null,
    mime_type: "image/png",
    kind: "image",
    byte_size: 100,
    width: 1,
    height: 1,
    duration_ms: null,
    tags: [],
    deleted_at: deletedAt,
    created_at: "2026-11-09T10:00:00Z",
    usage_count: usage,
  };
}

describe("mediaBinModel", () => {
  it("enables only unused rows for deletion in the library", () => {
    expect(
      mediaBinActions(
        [item("a", 0), item("b", 2), item("c", 0)],
        ["a", "b", "c"],
        "active",
      ),
    ).toEqual({
      deletableIds: ["a", "c"],
      restorableIds: [],
      purgeableIds: [],
      canDelete: true,
      canRestore: false,
      canPurge: false,
    });
    expect(
      mediaBinActions([item("b", 2)], ["b"], "active").canDelete,
    ).toBe(false);
  });

  it("restores every selected bin row but purges only unused rows", () => {
    expect(
      mediaBinActions(
        [
          item("a", 0, "2026-11-10T10:00:00Z"),
          item("b", 1, "2026-11-10T11:00:00Z"),
        ],
        ["a", "b"],
        "recycled",
      ),
    ).toEqual({
      deletableIds: [],
      restorableIds: ["a", "b"],
      purgeableIds: ["a"],
      canDelete: false,
      canRestore: true,
      canPurge: true,
    });
  });

  it("falls back from the selection to the focused row", () => {
    const items = [item("a", 0), item("b", 0)];
    expect(
      mediaActionTargets(items, ["a"], "b").map((entry) => entry.media_id),
    ).toEqual(["a"]);
    expect(
      mediaActionTargets(items, [], "b").map((entry) => entry.media_id),
    ).toEqual(["b"]);
    expect(mediaActionTargets(items, [], null)).toEqual([]);
  });

  it("writes confirmation copy for reversible and permanent actions", () => {
    expect(deleteConfirmation(1, 0)).toMatchObject({
      confirmLabel: "Move to Recycle Bin",
    });
    expect(deleteConfirmation(3, 2).message).toContain(
      "2 in-use item(s) will be kept",
    );
    expect(purgeConfirmation(2, 1)).toMatchObject({
      title: "Delete 2 media items permanently?",
      confirmLabel: "Delete 2 permanently",
    });
    expect(purgeConfirmation(2, 1).message).toContain(
      "1 in-use item(s) will stay",
    );
    expect(emptyConfirmation(1).message).toContain("1 media item");
    expect(emptyConfirmation(3).message).toContain("3 media items");
  });
});
