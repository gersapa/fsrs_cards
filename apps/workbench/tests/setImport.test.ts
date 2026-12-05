import type {
  ImportReport,
  SetBegin,
  SetStaged,
  SplitSetPart,
} from "@fsrs-cards/api-client";
import { describe, expect, it, vi } from "vitest";

import {
  EMPTY_SET_IMPORT_STATE,
  remainingSetParts,
  runSetImport,
  setStagedLabel,
  type SetImportDependencies,
} from "../src/panels/transfer/import/setImport";

const part = (name: string): SplitSetPart => ({
  name,
  size: 10,
  sha256: "a".repeat(64),
  notes: 2,
  cards: 2,
  media_count: 0,
  media_bytes: 0,
});

const begin: SetBegin = {
  set_id: "set-1",
  format: "fszd",
  part_count: 3,
  parts: [
    part("Cardiology.part01.fszd"),
    part("Cardiology.part02.fszd"),
    part("Cardiology.part03.fszd"),
  ],
};

function staged(stagedNames: string[], complete: boolean): SetStaged {
  return {
    set_id: "set-1",
    staged: stagedNames,
    missing: complete ? [] : ["Cardiology.part03.fszd"],
    complete,
  };
}

function report(overrides: Partial<ImportReport> = {}): ImportReport {
  return {
    format: "fszd",
    added: 4,
    updated: 0,
    unchanged: 0,
    ignored: 0,
    skipped: 0,
    total_rows: 4,
    cancelled: false,
    rolled_back: false,
    counts: {},
    errors: [],
    errors_total: 0,
    errors_truncated: false,
    warnings: [],
    ...overrides,
  };
}

function files() {
  return {
    parent: new File(["p1"], "Cardiology.part01.fszd"),
    part2: new File(["p2"], "Cardiology.part02.fszd"),
    part3: new File(["p3"], "Cardiology.part03.fszd"),
  };
}

function dependencies(
  overrides: Partial<SetImportDependencies> = {},
  state = files(),
): SetImportDependencies {
  return {
    begin: vi.fn(async () => begin),
    addPart: vi.fn(async (_setId, file) =>
      file.name.endsWith("part02")
        ? staged(["Cardiology.part01.fszd", "Cardiology.part02.fszd"], false)
        : staged(
            [
              "Cardiology.part01.fszd",
              "Cardiology.part02.fszd",
              "Cardiology.part03.fszd",
            ],
            true,
          ),
    ),
    commit: vi.fn(async () => report()),
    remove: vi.fn(async () => undefined),
    resolve: vi.fn(async () => ({
      parent: state.parent,
      parts: [state.part2, state.part3],
    })),
    ...overrides,
  };
}

describe("split set import", () => {
  it("reports the remaining parts after part01", () => {
    expect(remainingSetParts(begin)).toEqual([
      "Cardiology.part02.fszd",
      "Cardiology.part03.fszd",
    ]);
    expect(
      setStagedLabel(["a", "b"], []),
    ).toContain("All 2 parts staged");
    expect(setStagedLabel([], ["c"])).toContain("missing c");
  });

  it("begins, resolves, stages every part, then commits once", async () => {
    const state = files();
    const addPart = vi.fn(async (_setId: string, file: File) =>
      file.name.endsWith("part02")
        ? staged(["Cardiology.part01.fszd", "Cardiology.part02.fszd"], false)
        : staged(
            [
              "Cardiology.part01.fszd",
              "Cardiology.part02.fszd",
              "Cardiology.part03.fszd",
            ],
            true,
          ),
    );
    const deps = dependencies({ addPart }, state);
    const phases: string[] = [];
    const outcome = await runSetImport(deps, {
      parent: state.parent,
      options: '{"mode":"merge"}',
      progressId: "progress-1",
      onState: (next) => phases.push(next.phase),
    });

    expect(deps.begin).toHaveBeenCalledWith(state.parent);
    expect(deps.resolve).toHaveBeenCalledWith(state.parent, [
      "Cardiology.part02.fszd",
      "Cardiology.part03.fszd",
    ]);
    expect(addPart.mock.calls.map((call) => call[1].name)).toEqual([
      "Cardiology.part02.fszd",
      "Cardiology.part03.fszd",
    ]);
    expect(deps.commit).toHaveBeenCalledWith(
      "set-1",
      '{"mode":"merge"}',
      "progress-1",
      undefined,
    );
    expect(deps.remove).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("imported");
    if (outcome.kind === "imported") {
      expect(outcome.report.added).toBe(4);
      expect(outcome.state.complete).toBe(true);
      expect(outcome.state.phase).toBe("committed");
      expect(outcome.state.recordTotal).toBe(6);
    }
    expect(phases).toContain("resolving");
    expect(phases).toContain("staging");
    expect(phases).toContain("committing");
  });

  it("deletes staging when the folder picker is cancelled", async () => {
    const state = files();
    const deps = dependencies(
      { resolve: vi.fn(async () => null) },
      state,
    );
    const outcome = await runSetImport(deps, {
      parent: state.parent,
      options: "{}",
    });
    expect(outcome.kind).toBe("cancelled");
    expect(deps.commit).not.toHaveBeenCalled();
    expect(deps.remove).toHaveBeenCalledWith("set-1");
  });

  it("fails and cleans up when a listed part is missing", async () => {
    const state = files();
    const deps = dependencies(
      {
        resolve: vi.fn(async () => ({
          parent: state.parent,
          parts: [state.part2],
        })),
      },
      state,
    );
    const outcome = await runSetImport(deps, {
      parent: state.parent,
      options: "{}",
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") {
      expect(String(outcome.error)).toContain("part03");
    }
    expect(deps.remove).toHaveBeenCalledWith("set-1");
  });

  it("aborts before uploads and applies no rows", async () => {
    const state = files();
    const controller = new AbortController();
    const deps = dependencies(
      {
        begin: vi.fn(async () => {
          controller.abort();
          return begin;
        }),
      },
      state,
    );
    const outcome = await runSetImport(deps, {
      parent: state.parent,
      options: "{}",
      signal: controller.signal,
    });
    expect(outcome.kind).toBe("cancelled");
    expect(deps.addPart).not.toHaveBeenCalled();
    expect(deps.commit).not.toHaveBeenCalled();
    expect(deps.remove).toHaveBeenCalledWith("set-1");
  });

  it("cleans up when commit fails", async () => {
    const state = files();
    const deps = dependencies(
      {
        commit: vi.fn(async () => {
          throw new Error("commit failed");
        }),
      },
      state,
    );
    const outcome = await runSetImport(deps, {
      parent: state.parent,
      options: "{}",
    });
    expect(outcome.kind).toBe("failed");
    expect(deps.remove).toHaveBeenCalledWith("set-1");
  });

  it("exposes an empty starting state", () => {
    expect(EMPTY_SET_IMPORT_STATE.setId).toBeNull();
    expect(EMPTY_SET_IMPORT_STATE.complete).toBe(false);
  });
});
