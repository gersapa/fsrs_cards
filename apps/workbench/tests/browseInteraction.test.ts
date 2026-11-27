import { describe, expect, it } from "vitest";

import {
  navigationMode,
  navigationTarget,
  pageStep,
  rangeIds,
  toggleId,
} from "../src/shell/rowSelection";
import {
  buildRowMenuItems,
  clampMenuPosition,
  commonFlag,
  firstEnabledMenuIndex,
  nextEnabledMenuIndex,
  type RowMenuContext,
} from "../src/panels/browse/rowMenuModel";
import { FLAG_LABELS } from "../src/panels/browse/browseUtils";

describe("browse table navigation helpers", () => {
  const base = {
    shiftKey: false,
    controlKey: false,
    index: 1,
    count: 5,
    pageStep: 2,
  };

  it("moves and clamps arrow, home, end, and page targets", () => {
    expect(navigationTarget({ ...base, key: "ArrowDown" })).toEqual({
      index: 2,
      mode: "select",
    });
    expect(navigationTarget({ ...base, key: "ArrowUp" })).toEqual({
      index: 0,
      mode: "select",
    });
    expect(navigationTarget({ ...base, key: "Home" })?.index).toBe(0);
    expect(navigationTarget({ ...base, key: "End" })?.index).toBe(4);
    expect(navigationTarget({ ...base, key: "PageDown" })?.index).toBe(3);
    expect(navigationTarget({ ...base, key: "PageUp" })?.index).toBe(0);
    expect(navigationTarget({ ...base, key: "ArrowDown", index: 4 })?.index).toBe(
      4,
    );
    expect(navigationTarget({ ...base, key: "ArrowUp", index: 0 })?.index).toBe(0);
    expect(navigationTarget({ ...base, key: "Enter" })).toBeNull();
    expect(navigationTarget({ ...base, key: "ArrowDown", count: 0 })).toBeNull();
  });

  it("starts on the first row when nothing is focused", () => {
    expect(navigationTarget({ ...base, key: "ArrowDown", index: -1 })?.index).toBe(
      1,
    );
    expect(navigationTarget({ ...base, key: "End", index: -1 })?.index).toBe(4);
  });

  it("maps modifiers to select, extend, and focus-only", () => {
    expect(navigationMode(false, false)).toBe("select");
    expect(navigationMode(true, false)).toBe("extend");
    expect(navigationMode(false, true)).toBe("focus");
    expect(navigationMode(true, true)).toBe("focus");
    expect(
      navigationTarget({ ...base, key: "ArrowDown", shiftKey: true })?.mode,
    ).toBe("extend");
    expect(
      navigationTarget({ ...base, key: "ArrowDown", controlKey: true })?.mode,
    ).toBe("focus");
  });

  it("computes a visible page step with a one-row overlap", () => {
    expect(pageStep(480, 24)).toBe(19);
    expect(pageStep(24, 24)).toBe(1);
    expect(pageStep(0, 24)).toBe(1);
    expect(pageStep(480, 0)).toBe(1);
    expect(pageStep(Number.NaN, 24)).toBe(1);
  });

  it("builds an inclusive range in table order and toggles ids", () => {
    const ids = ["a", "b", "c", "d"];
    expect(rangeIds(ids, "a", "c")).toEqual(["a", "b", "c"]);
    expect(rangeIds(ids, "c", "a")).toEqual(["a", "b", "c"]);
    expect(rangeIds(ids, "z", "a")).toBeNull();
    expect(rangeIds(ids, null, "a")).toBeNull();
    expect(toggleId(["a", "c"], "b")).toEqual(["a", "c", "b"]);
    expect(toggleId(["a", "c"], "a")).toEqual(["c"]);
  });
});

describe("browse row menu model", () => {
  const context = (patch: Partial<RowMenuContext> = {}): RowMenuContext => ({
    cardCount: 2,
    noteCount: 2,
    allSuspended: false,
    anySuspended: false,
    allBuried: false,
    anyBuried: false,
    allMarked: false,
    commonFlag: 0,
    anyNonNew: true,
    busy: false,
    ...patch,
  });

  const ids = (items: ReturnType<typeof buildRowMenuItems>) =>
    items.flatMap((item) => (item.kind === "item" ? [item.id] : []));

  const byId = (items: ReturnType<typeof buildRowMenuItems>) =>
    new Map(
      items.flatMap((item) => (item.kind === "item" ? [[item.id, item]] : [])),
    );

  it("builds the main sections in order", () => {
    expect(ids(buildRowMenuItems("main", context()))).toEqual([
      "review-menu",
      "edit",
      "edit-notes",
      "change-note-type",
      "suspend",
      "unsuspend",
      "bury",
      "unbury",
      "reset",
      "reschedule",
      "flags",
      "info",
      "copy-guid",
      "copy-card-id",
      "mark",
      "copy",
      "export",
      "related",
      "assistant",
      "delete",
    ]);
  });

  it("disables actions that cannot apply to the selection", () => {
    const items = buildRowMenuItems(
      "main",
      context({
        cardCount: 1,
        noteCount: 1,
        allSuspended: true,
        anySuspended: true,
        allBuried: true,
        anyBuried: true,
        anyNonNew: false,
        allMarked: true,
      }),
    );
    const lookup = byId(items);
    expect(lookup.get("suspend")).toMatchObject({ disabled: true });
    expect(lookup.get("unsuspend")).toMatchObject({ disabled: false });
    expect(lookup.get("bury")).toMatchObject({ disabled: true });
    expect(lookup.get("unbury")).toMatchObject({ disabled: false });
    expect(lookup.get("reschedule")).toMatchObject({ disabled: true });
    expect(lookup.get("mark")).toMatchObject({ label: "Unmark notes" });
    expect(lookup.get("copy")).toMatchObject({ disabled: false });
    expect(lookup.get("info")).toMatchObject({ disabled: false });
    expect(lookup.get("change-note-type")).toMatchObject({ disabled: false });
  });

  it("offers one Review submenu as the first action of a selection", () => {
    const lookup = byId(buildRowMenuItems("main", context({ cardCount: 3, noteCount: 2 })));
    expect(lookup.get("review-menu")).toMatchObject({
      label: "Review",
      disabled: false,
      hasSubmenu: true,
    });
    const review = byId(buildRowMenuItems("review", context({ cardCount: 3 })));
    expect([...review.keys()]).toEqual([
      "review",
      "review-forced",
      "review-cram",
      "back",
    ]);
    expect(review.get("review")).toMatchObject({
      label: "Standard",
      disabled: false,
    });
    expect(review.get("review-forced")).toMatchObject({ label: "Forced" });
    expect(review.get("review-cram")).toMatchObject({
      label: "Cram (practice)",
    });
    expect(
      byId(buildRowMenuItems("main", context({ cardCount: 0, noteCount: 0 }))).get(
        "review-menu",
      ),
    ).toMatchObject({ disabled: true });
    expect(
      byId(buildRowMenuItems("main", context({ busy: true }))).get(
        "review-menu",
      ),
    ).toMatchObject({ disabled: true });
  });

  it("requires one note for note-level actions", () => {
    const lookup = byId(
      buildRowMenuItems("main", context({ cardCount: 3, noteCount: 2 })),
    );
    expect(lookup.get("copy")).toMatchObject({ disabled: true });
    expect(lookup.get("related")).toMatchObject({ disabled: true });
    expect(lookup.get("edit-notes")).toMatchObject({ disabled: true });
    expect(lookup.get("copy-guid")).toMatchObject({ disabled: true });
    expect(lookup.get("copy-card-id")).toMatchObject({ disabled: true });
    expect(lookup.get("export")).toMatchObject({ disabled: false });
  });

  it("copies identifiers for a single card and note", () => {
    const lookup = byId(
      buildRowMenuItems("main", context({ cardCount: 1, noteCount: 1 })),
    );
    expect(lookup.get("copy-guid")).toMatchObject({
      label: "Copy note GUID",
      disabled: false,
    });
    expect(lookup.get("copy-card-id")).toMatchObject({
      label: "Copy card ID",
      disabled: false,
    });
  });

  it("disables mutating actions while busy", () => {
    const items = buildRowMenuItems("main", context({ busy: true }));
    for (const item of items) {
      if (
        item.kind === "item" &&
        item.id !== "edit" &&
        item.id !== "edit-notes"
      ) {
        expect(item.disabled).toBe(true);
      }
    }
  });

  it("lists every flag as a radio with the shared value checked", () => {
    const items = buildRowMenuItems("flags", context({ commonFlag: 3 }));
    const flags = items.filter(
      (item) => item.kind === "item" && item.flag !== undefined,
    );
    expect(flags).toHaveLength(FLAG_LABELS.length);
    const checked = flags.filter(
      (item) => item.kind === "item" && item.checked,
    );
    expect(checked).toHaveLength(1);
    expect(checked[0]).toMatchObject({ id: "flag-3" });
    expect(ids(buildRowMenuItems("flags", context({ commonFlag: null })))).toContain(
      "back",
    );
    expect(
      buildRowMenuItems("flags", context({ commonFlag: null })).some(
        (item) => item.kind === "item" && item.checked,
      ),
    ).toBe(false);
  });

  it("summarises the shared flag or reports mixed selections", () => {
    expect(commonFlag([])).toBeNull();
    expect(commonFlag([1, 1])).toBe(1);
    expect(commonFlag([1, 2])).toBeNull();
    expect(commonFlag([0, 0])).toBe(0);
    const flagItem = byId(
      buildRowMenuItems("main", context({ commonFlag: null })),
    ).get("flags");
    expect(flagItem).toMatchObject({ hint: "mixed" });
  });

  it("offers the two table formats in a submenu", () => {
    expect(ids(buildRowMenuItems("export", context()))).toEqual([
      "export-notes-table",
      "export-cards-table",
      "back",
    ]);
  });

  it("skips separators and disabled items when moving menu focus", () => {
    const items = buildRowMenuItems("main", context());
    const first = firstEnabledMenuIndex(items);
    expect(items[first]).toMatchObject({ id: "review-menu" });
    expect(items[nextEnabledMenuIndex(items, first, 1)]).toMatchObject({
      id: "edit",
    });
    // Edit in Notes panel is disabled for two notes; bulk Change Note Type is
    // enabled, so focus lands there before Suspend.
    const editIndex = items.findIndex(
      (item) => item.kind === "item" && item.id === "edit",
    );
    expect(items[nextEnabledMenuIndex(items, editIndex, 1)]).toMatchObject({
      id: "change-note-type",
    });
    expect(items[nextEnabledMenuIndex(items, first, -1)]).toMatchObject({
      id: "delete",
    });
    expect(nextEnabledMenuIndex([], 0, 1)).toBe(-1);
  });

  it("clamps a cursor menu inside the viewport and flips at the bottom", () => {
    expect(
      clampMenuPosition({
        x: 900,
        y: 400,
        width: 240,
        height: 300,
        viewportWidth: 1000,
        viewportHeight: 700,
      }),
    ).toEqual({ x: 752, y: 100 });
    expect(
      clampMenuPosition({
        x: 4,
        y: 4,
        width: 240,
        height: 300,
        viewportWidth: 1000,
        viewportHeight: 700,
      }),
    ).toEqual({ x: 8, y: 8 });
  });
});
