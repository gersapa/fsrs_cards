import type {
  DocumentFolderOut,
  DocumentSummaryOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildDocumentFolderTree,
  canMoveFolder,
  descendantFolderIds,
  documentCountsByFolder,
  documentFolderPath,
  documentsForSelection,
} from "../src/shell/documentTree/documentTreeBuilder";

function folder(
  id: string,
  parentId: string | null,
  name: string,
  position: number,
): DocumentFolderOut {
  return {
    folder_id: id,
    parent_id: parentId,
    name,
    position,
    created_at: "2026-12-14T00:00:00Z",
    updated_at: "2026-12-14T00:00:00Z",
  };
}

function document(id: string, folderId: string | null): DocumentSummaryOut {
  return {
    document_id: id,
    title: id,
    context: "",
    folder_id: folderId,
    tags: [],
    created_at: "2026-12-14T00:00:00Z",
    updated_at: "2026-12-14T00:00:00Z",
  };
}

const folders = [
  folder("step1", null, "Step 1", 0),
  folder("cardio", "step1", "Cardiology", 1),
  folder("renal", "step1", "Renal", 0),
  folder("arrhythmia", "cardio", "Arrhythmias", 0),
];

describe("documentTreeBuilder", () => {
  it("nests folders in sibling position order", () => {
    const tree = buildDocumentFolderTree(folders);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.folder.folder_id).toBe("step1");
    expect(tree[0]?.children.map((node) => node.folder.folder_id)).toEqual([
      "renal",
      "cardio",
    ]);
    expect(tree[0]?.children[1]?.children[0]?.folder.name).toBe(
      "Arrhythmias",
    );
  });

  it("builds readable folder paths", () => {
    expect(documentFolderPath(folders, "arrhythmia")).toBe(
      "Step 1 / Cardiology / Arrhythmias",
    );
  });

  it("counts direct documents and filters the selection", () => {
    const documents = [
      document("a", "cardio"),
      document("b", "cardio"),
      document("c", null),
      document("d", "renal"),
    ];
    expect(documentCountsByFolder(documents).get("cardio")).toBe(2);
    expect(
      documentsForSelection(documents, "cardio").map(
        (item) => item.document_id,
      ),
    ).toEqual(["a", "b"]);
    expect(
      documentsForSelection(documents, null).map((item) => item.document_id),
    ).toEqual(["a", "b", "c", "d"]);
  });

  it("prevents moving a folder under itself or a descendant", () => {
    expect(descendantFolderIds(folders, "step1")).toEqual(
      new Set(["cardio", "renal", "arrhythmia"]),
    );
    expect(canMoveFolder(folders, "step1", "step1")).toBe(false);
    expect(canMoveFolder(folders, "step1", "arrhythmia")).toBe(false);
    expect(canMoveFolder(folders, "arrhythmia", "step1")).toBe(true);
    expect(canMoveFolder(folders, "step1", null)).toBe(true);
    expect(canMoveFolder(folders, "step1", "missing")).toBe(false);
  });
});
