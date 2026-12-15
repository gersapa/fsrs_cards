import type {
  DocumentFolderOut,
  DocumentSummaryOut,
} from "@fsrs-cards/api-client";

export interface DocumentFolderNode {
  folder: DocumentFolderOut;
  children: DocumentFolderNode[];
}

function compareFolders(
  left: DocumentFolderOut,
  right: DocumentFolderOut,
): number {
  if (left.position !== right.position) {
    return left.position - right.position;
  }
  if (left.created_at !== right.created_at) {
    return left.created_at < right.created_at ? -1 : 1;
  }
  return left.folder_id < right.folder_id
    ? -1
    : left.folder_id > right.folder_id
      ? 1
      : 0;
}

/** Nested folder tree in sibling position order; guards against bad cycles. */
export function buildDocumentFolderTree(
  folders: readonly DocumentFolderOut[],
): DocumentFolderNode[] {
  const byParent = new Map<string | null, DocumentFolderOut[]>();
  for (const folder of folders) {
    const key = folder.parent_id ?? null;
    const bucket = byParent.get(key);
    if (bucket) {
      bucket.push(folder);
    } else {
      byParent.set(key, [folder]);
    }
  }
  for (const bucket of byParent.values()) {
    bucket.sort(compareFolders);
  }
  const build = (
    parentId: string | null,
    ancestors: ReadonlySet<string>,
  ): DocumentFolderNode[] =>
    (byParent.get(parentId) ?? [])
      .filter((folder) => !ancestors.has(folder.folder_id))
      .map((folder) => {
        const next = new Set(ancestors);
        next.add(folder.folder_id);
        return {
          folder,
          children: build(folder.folder_id, next),
        };
      });
  return build(null, new Set());
}

/** A readable path such as "Step 1 / Cardiology". */
export function documentFolderPath(
  folders: readonly DocumentFolderOut[],
  folderId: string,
): string {
  const byId = new Map(folders.map((folder) => [folder.folder_id, folder]));
  const names: string[] = [];
  const seen = new Set<string>();
  let current: string | null = folderId;
  while (current !== null && !seen.has(current)) {
    seen.add(current);
    const folder = byId.get(current);
    if (!folder) {
      break;
    }
    names.unshift(folder.name);
    current = folder.parent_id;
  }
  return names.join(" / ");
}

/** Direct (non-recursive) document counts keyed by folder ID. */
export function documentCountsByFolder(
  documents: readonly DocumentSummaryOut[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const document of documents) {
    if (document.folder_id === null) {
      continue;
    }
    counts.set(document.folder_id, (counts.get(document.folder_id) ?? 0) + 1);
  }
  return counts;
}

/** Documents listed for a folder selection; null selects all documents. */
export function documentsForSelection(
  documents: readonly DocumentSummaryOut[],
  folderId: string | null,
): DocumentSummaryOut[] {
  if (folderId === null) {
    return [...documents];
  }
  return documents.filter((document) => document.folder_id === folderId);
}

/** Every descendant folder ID of a folder, excluding the folder itself. */
export function descendantFolderIds(
  folders: readonly DocumentFolderOut[],
  folderId: string,
): Set<string> {
  const children = new Map<string | null, DocumentFolderOut[]>();
  for (const folder of folders) {
    const key = folder.parent_id ?? null;
    const bucket = children.get(key);
    if (bucket) {
      bucket.push(folder);
    } else {
      children.set(key, [folder]);
    }
  }
  const result = new Set<string>();
  const stack = [folderId];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    for (const child of children.get(current) ?? []) {
      if (!result.has(child.folder_id)) {
        result.add(child.folder_id);
        stack.push(child.folder_id);
      }
    }
  }
  return result;
}

/** Rejects moving a folder under itself or one of its descendants. */
export function canMoveFolder(
  folders: readonly DocumentFolderOut[],
  folderId: string,
  targetParentId: string | null,
): boolean {
  if (targetParentId === null) {
    return true;
  }
  if (targetParentId === folderId) {
    return false;
  }
  if (!folders.some((folder) => folder.folder_id === targetParentId)) {
    return false;
  }
  return !descendantFolderIds(folders, folderId).has(targetParentId);
}
