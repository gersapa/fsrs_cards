import type {
  ImportReport,
  SetBegin,
  SetStaged,
} from "@fsrs-cards/api-client";

import type { ArchiveSetFiles } from "../../../platform/types";

/** The part names that still need uploading after part01 was staged. */
export function remainingSetParts(begin: SetBegin): string[] {
  return (begin.parts ?? []).slice(1).map((part) => part.name);
}

export function setStagedLabel(
  staged: readonly string[],
  missing: readonly string[],
): string {
  if (missing.length > 0) {
    return `Staged ${staged.length}; missing ${missing.join(", ")}.`;
  }
  return staged.length === 0
    ? "No parts staged yet."
    : `All ${staged.length} parts staged.`;
}

export interface SetImportState {
  setId: string | null;
  format: "fszc" | "fszd" | null;
  partCount: number;
  recordTotal: number;
  staged: string[];
  missing: string[];
  complete: boolean;
  phase: "beginning" | "resolving" | "staging" | "committing" | "committed";
}

export const EMPTY_SET_IMPORT_STATE: SetImportState = {
  setId: null,
  format: null,
  partCount: 0,
  recordTotal: 0,
  staged: [],
  missing: [],
  complete: false,
  phase: "beginning",
};

export interface SetImportDependencies {
  begin(parent: File): Promise<SetBegin>;
  addPart(setId: string, file: File): Promise<SetStaged>;
  commit(
    setId: string,
    options: string,
    progressId?: string,
    signal?: AbortSignal,
  ): Promise<ImportReport>;
  remove(setId: string): Promise<void>;
  resolve(
    parent: File,
    expectedNames: string[],
  ): Promise<ArchiveSetFiles | null>;
}

export interface SetImportOptions {
  parent: File;
  /** JSON-encoded FszImportOptions or FszcImportOptions. */
  options: string;
  signal?: AbortSignal;
  progressId?: string;
  onState?: (state: SetImportState) => void;
}

export type SetImportOutcome =
  | { kind: "imported"; report: ImportReport; state: SetImportState }
  | { kind: "cancelled"; state: SetImportState }
  | { kind: "failed"; error: unknown; state: SetImportState };

function abortError(): DOMException {
  return new DOMException("The set import was cancelled.", "AbortError");
}

/**
 * Stage every part of a split set, then import it in one atomic commit.
 *
 * Nothing is written to the library until `commit`. Cancelling before that
 * deletes the temporary staging folder. The first upload is part01, whose
 * manifest lists the expected remainder.
 */
export async function runSetImport(
  deps: SetImportDependencies,
  options: SetImportOptions,
): Promise<SetImportOutcome> {
  let state: SetImportState = { ...EMPTY_SET_IMPORT_STATE };
  const update = (patch: Partial<SetImportState>) => {
    state = { ...state, ...patch };
    options.onState?.(state);
  };
  const abortIfRequested = () => {
    if (options.signal?.aborted) {
      throw abortError();
    }
  };
  const cleanup = async (setId: string | null) => {
    if (setId === null) {
      return;
    }
    try {
      await deps.remove(setId);
    } catch {
      // The server may already have dropped an expired set.
    }
  };

  let setId: string | null = null;
  try {
    update({ phase: "beginning" });
    const begin = await deps.begin(options.parent);
    setId = begin.set_id;
    update({
      setId: begin.set_id,
      format: begin.format,
      partCount: begin.part_count,
      recordTotal: (begin.parts ?? []).reduce(
        (sum, part) => sum + (part.notes ?? 0),
        0,
      ),
      staged: (begin.parts ?? [])
        .slice(0, 1)
        .map((part) => part.name),
      missing: remainingSetParts(begin),
    });
    abortIfRequested();

    const expected = remainingSetParts(begin);
    if (expected.length > 0) {
      update({ phase: "resolving", missing: expected });
      const resolved = await deps.resolve(options.parent, expected);
      if (resolved === null) {
        await cleanup(setId);
        return { kind: "cancelled", state };
      }
      const byName = new Map(
        resolved.parts.map((file) => [file.name, file] as const),
      );
      for (const name of expected) {
        abortIfRequested();
        const file = byName.get(name);
        if (!file) {
          throw new Error(`The selected folder is missing set part “${name}”.`);
        }
        update({ phase: "staging" });
        const staged = await deps.addPart(begin.set_id, file);
        update({
          staged: staged.staged,
          missing: staged.missing,
          complete: staged.complete,
        });
      }
      abortIfRequested();
      if (!state.complete) {
        throw new Error(
          `The set is incomplete${state.missing.length ? `: ${state.missing.join(", ")}` : "."}`,
        );
      }
    } else if ((begin.parts ?? []).length !== begin.part_count) {
      throw new Error("part01 does not describe every set part.");
    }

    abortIfRequested();
    update({ phase: "committing", complete: true, missing: [] });
    const report = await deps.commit(
      begin.set_id,
      options.options,
      options.progressId,
      options.signal,
    );
    update({ phase: "committed" });
    return { kind: "imported", report, state };
  } catch (error) {
    await cleanup(setId);
    if (error instanceof DOMException && error.name === "AbortError") {
      return { kind: "cancelled", state };
    }
    return { kind: "failed", error, state };
  }
}
