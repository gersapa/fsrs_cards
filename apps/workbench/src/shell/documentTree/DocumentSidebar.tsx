import type {
  DocumentFolderOut,
  DocumentSummaryOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DragEvent as ReactDragEvent,
  FormEvent,
  MouseEvent as ReactMouseEvent,
} from "react";

import { ConfirmDialog } from "../ConfirmDialog";
import { ContextMenu } from "../ContextMenu";
import { HelpButton } from "../HelpButton";
import { useServices } from "../PanelServicesContext";
import type { PanelType } from "../types";
import {
  buildDocumentFolderTree,
  canMoveFolder,
  descendantFolderIds,
  documentCountsByFolder,
  documentFolderPath,
  documentsForSelection,
  type DocumentFolderNode,
} from "./documentTreeBuilder";
import styles from "./DocumentSidebar.module.css";

function ReadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z" />
      <path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5Z" />
      <path d="M8 7h8M8 10.5h6" />
    </svg>
  );
}

function NewDocumentIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 4h9l5 5v11H5V4Zm8 1v5h5" />
      <path d="M12 12v6M9 15h6" />
    </svg>
  );
}

function OpenDocumentIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 7.5V5h6l2 2h8v3" />
      <path d="M3.5 7.5h17l-2 11h-15l0-11Z" />
    </svg>
  );
}

function BrowserIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="5" width="16" height="14" rx="1.5" />
      <path d="M4 9h16M9 9v10" />
    </svg>
  );
}

function FolderIcon({ open }: { open: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {open ? (
        <path d="M3.5 7.5V5h6l2 2h9v3M3.5 7.5h17l-2 11h-15V7.5Z" />
      ) : (
        <path d="M3.5 5h6l2 2h9v12h-17V5Z" />
      )}
    </svg>
  );
}

type FolderDialogState =
  | { kind: "create"; parentId: string | null }
  | { kind: "rename"; folder: DocumentFolderOut };

interface DragState {
  kind: "document" | "folder";
  id: string;
}

const ROOT_DROP_TARGET = "root";

export function DocumentSidebar({
  selectedFolderId,
  onSelectFolder,
  onOpenDocument,
  onCreateDocument,
  onOpenDocuments,
  onOpenPanel,
}: {
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;
  onOpenDocument: (documentId: string, title: string) => void;
  onCreateDocument: () => void;
  onOpenDocuments: () => void;
  onOpenPanel: (type: PanelType) => void;
}) {
  const { client, events } = useServices();
  const [folders, setFolders] = useState<DocumentFolderOut[] | null>(null);
  const [documents, setDocuments] = useState<DocumentSummaryOut[] | null>(
    null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [optionsPos, setOptionsPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [organize, setOrganize] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const initializedExpand = useRef(false);
  const optionsRef = useRef<HTMLDivElement | null>(null);
  const optionsButtonRef = useRef<HTMLButtonElement | null>(null);
  const [dialog, setDialog] = useState<FolderDialogState | null>(null);
  const [dialogName, setDialogName] = useState("");
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DocumentFolderOut | null>(
    null,
  );
  const [folderMenu, setFolderMenu] = useState<{
    x: number;
    y: number;
    folderId: string;
  } | null>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [folderList, documentList] = await Promise.all([
        client.listDocumentFolders(),
        client.listDocuments(),
      ]);
      setFolders(folderList);
      setDocuments(documentList);
      setLoadError(null);
    } catch (caught) {
      setLoadError(
        caught instanceof Error
          ? caught.message
          : "Could not load documents.",
      );
    }
  }, [client]);

  useEffect(() => {
    void reload();
    const offDocuments = events.on("documents.changed", () => {
      void reload();
    });
    const offFolders = events.on("documentFolders.changed", () => {
      void reload();
    });
    return () => {
      offDocuments();
      offFolders();
    };
  }, [events, reload]);

  useEffect(() => {
    if (folders === null || initializedExpand.current) {
      return;
    }
    initializedExpand.current = true;
    setExpanded(new Set(folders.map((folder) => folder.folder_id)));
  }, [folders]);

  useEffect(() => {
    if (folders === null || selectedFolderId === null) {
      return;
    }
    if (!folders.some((folder) => folder.folder_id === selectedFolderId)) {
      onSelectFolder(null);
    }
  }, [folders, onSelectFolder, selectedFolderId]);

  useEffect(() => {
    if (!optionsOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!optionsRef.current?.contains(event.target as Node)) {
        setOptionsOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [optionsOpen]);

  const folderList = useMemo(() => folders ?? [], [folders]);
  const documentList = useMemo(() => documents ?? [], [documents]);
  const tree = useMemo(() => buildDocumentFolderTree(folderList), [folderList]);
  const counts = useMemo(
    () => documentCountsByFolder(documentList),
    [documentList],
  );
  const selectedDocuments = useMemo(
    () => documentsForSelection(documentList, selectedFolderId),
    [documentList, selectedFolderId],
  );

  function openCreateDialog(parentId: string | null) {
    setDialog({ kind: "create", parentId });
    setDialogName("");
    setDialogError(null);
    setOptionsOpen(false);
    setFolderMenu(null);
  }

  function openRenameDialog(folder: DocumentFolderOut) {
    setDialog({ kind: "rename", folder });
    setDialogName(folder.name);
    setDialogError(null);
    setFolderMenu(null);
  }

  function toggleExpanded(folderId: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  }

  function expandFolder(folderId: string) {
    setExpanded((current) => {
      if (current.has(folderId)) {
        return current;
      }
      const next = new Set(current);
      next.add(folderId);
      return next;
    });
  }

  async function submitFolderDialog(event: FormEvent) {
    event.preventDefault();
    if (dialog === null || busy) {
      return;
    }
    const name = dialogName.trim();
    if (name === "") {
      setDialogError("Enter a folder name.");
      return;
    }
    setBusy(true);
    setDialogError(null);
    setActionError(null);
    try {
      if (dialog.kind === "create") {
        const created = await client.createDocumentFolder({
          name,
          parent_id: dialog.parentId,
        });
        if (dialog.parentId !== null) {
          expandFolder(dialog.parentId);
        }
        setFolders((current) => [...(current ?? []), created]);
        events.emit("documentFolders.changed", {});
        onSelectFolder(created.folder_id);
      } else {
        const updated = await client.updateDocumentFolder(
          dialog.folder.folder_id,
          { name },
        );
        setFolders((current) =>
          (current ?? []).map((folder) =>
            folder.folder_id === updated.folder_id ? updated : folder,
          ),
        );
        events.emit("documentFolders.changed", {});
      }
      setDialog(null);
    } catch (caught) {
      setDialogError(
        caught instanceof Error
          ? caught.message
          : "Could not save the folder.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function moveFolder(folderId: string, parentId: string | null) {
    if (busy) {
      return;
    }
    const folder = folderList.find((item) => item.folder_id === folderId);
    if (!folder || (folder.parent_id ?? null) === parentId) {
      return;
    }
    if (!canMoveFolder(folderList, folderId, parentId)) {
      return;
    }
    setBusy(true);
    setActionError(null);
    setFolderMenu(null);
    try {
      const updated = await client.updateDocumentFolder(folderId, {
        parent_id: parentId,
      });
      if (parentId !== null) {
        expandFolder(parentId);
      }
      setFolders((current) =>
        (current ?? []).map((item) =>
          item.folder_id === folderId ? updated : item,
        ),
      );
      events.emit("documentFolders.changed", {});
    } catch (caught) {
      setActionError(
        caught instanceof Error
          ? caught.message
          : "Could not move the folder.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteFolder() {
    if (deleteTarget === null || busy) {
      return;
    }
    const folder = deleteTarget;
    setBusy(true);
    setActionError(null);
    try {
      await client.deleteDocumentFolder(folder.folder_id);
      const descendants = descendantFolderIds(folderList, folder.folder_id);
      if (
        selectedFolderId === folder.folder_id ||
        (selectedFolderId !== null && descendants.has(selectedFolderId))
      ) {
        onSelectFolder(folder.parent_id);
      }
      setFolders((current) =>
        (current ?? [])
          .filter((item) => item.folder_id !== folder.folder_id)
          .map((item) =>
            item.parent_id === folder.folder_id
              ? { ...item, parent_id: folder.parent_id }
              : item,
          ),
      );
      setDocuments((current) =>
        (current ?? []).map((item) =>
          item.folder_id === folder.folder_id
            ? { ...item, folder_id: folder.parent_id }
            : item,
        ),
      );
      setDeleteTarget(null);
      events.emit("documentFolders.changed", {});
      events.emit("documents.changed", { documentId: folder.folder_id });
    } catch (caught) {
      setActionError(
        caught instanceof Error
          ? caught.message
          : "Could not delete the folder.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function moveDocument(documentId: string, folderId: string | null) {
    if (busy) {
      return;
    }
    const document = documentList.find(
      (item) => item.document_id === documentId,
    );
    if (!document || document.folder_id === folderId) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await client.updateDocument(documentId, { folder_id: folderId });
      setDocuments((current) =>
        (current ?? []).map((item) =>
          item.document_id === documentId
            ? { ...item, folder_id: folderId }
            : item,
        ),
      );
      events.emit("documents.changed", { documentId });
    } catch (caught) {
      setActionError(
        caught instanceof Error
          ? caught.message
          : "Could not move the document.",
      );
    } finally {
      setBusy(false);
    }
  }

  function resetDrag() {
    setDragging(null);
    setDropTarget(null);
  }

  function handleDocumentDragStart(
    event: ReactDragEvent<HTMLButtonElement>,
    documentId: string,
  ) {
    if (!organize) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", documentId);
    setDragging({ kind: "document", id: documentId });
  }

  function handleFolderDragStart(
    event: ReactDragEvent<HTMLButtonElement>,
    folderId: string,
  ) {
    if (!organize) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", folderId);
    setDragging({ kind: "folder", id: folderId });
  }

  function handleDragOver(
    event: ReactDragEvent<HTMLElement>,
    targetFolderId: string | null,
  ) {
    if (dragging === null) {
      return;
    }
    if (
      dragging.kind === "folder" &&
      !canMoveFolder(folderList, dragging.id, targetFolderId)
    ) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget(targetFolderId ?? ROOT_DROP_TARGET);
  }

  function handleDrop(
    event: ReactDragEvent<HTMLElement>,
    targetFolderId: string | null,
  ) {
    if (dragging === null) {
      return;
    }
    if (
      dragging.kind === "folder" &&
      !canMoveFolder(folderList, dragging.id, targetFolderId)
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const current = dragging;
    resetDrag();
    if (current.kind === "document") {
      void moveDocument(current.id, targetFolderId);
    } else {
      void moveFolder(current.id, targetFolderId);
    }
  }

  function openFolderMenu(
    event: ReactMouseEvent<HTMLElement>,
    folderId: string,
  ) {
    event.preventDefault();
    setFolderMenu({ x: event.clientX, y: event.clientY, folderId });
  }

  const menuFolder =
    folderMenu === null
      ? undefined
      : folderList.find((folder) => folder.folder_id === folderMenu.folderId);

  function renderFolderNode(node: DocumentFolderNode, depth: number) {
    const { folder, children } = node;
    const hasChildren = children.length > 0;
    const isExpanded = expanded.has(folder.folder_id);
    const isSelected = selectedFolderId === folder.folder_id;
    const isDropTarget = dropTarget === folder.folder_id;
    return (
      <li key={folder.folder_id}>
        <div
          className={`${styles.row} ${
            isDropTarget ? styles.dropActive : ""
          }`}
          style={{ paddingLeft: depth * 14 }}
          onContextMenu={(event) => openFolderMenu(event, folder.folder_id)}
          onDragOver={(event) => handleDragOver(event, folder.folder_id)}
          onDragLeave={() => {
            if (dropTarget === folder.folder_id) {
              setDropTarget(null);
            }
          }}
          onDrop={(event) => handleDrop(event, folder.folder_id)}
        >
          {hasChildren ? (
            <button
              type="button"
              className={styles.chevron}
              aria-label={
                isExpanded
                  ? `Collapse ${folder.name}`
                  : `Expand ${folder.name}`
              }
              aria-expanded={isExpanded}
              onClick={() => toggleExpanded(folder.folder_id)}
            >
              {isExpanded ? "▾" : "▸"}
            </button>
          ) : (
            <span className={styles.chevronSpacer} aria-hidden="true" />
          )}
          <button
            type="button"
            className={`${styles.folderButton} ${
              isSelected ? styles.rowSelected : ""
            }`}
            aria-current={isSelected ? "true" : undefined}
            data-testid={`document-folder-${folder.name}`}
            draggable={organize}
            onDragStart={(event) =>
              handleFolderDragStart(event, folder.folder_id)
            }
            onDragEnd={resetDrag}
            onClick={() => onSelectFolder(folder.folder_id)}
            onDoubleClick={() => {
              if (hasChildren) {
                toggleExpanded(folder.folder_id);
              }
            }}
            title={documentFolderPath(folderList, folder.folder_id)}
          >
            <span className={styles.folderIcon}>
              <FolderIcon open={isExpanded} />
            </span>
            <span className={styles.name}>{folder.name}</span>
            <span className={styles.count}>
              {counts.get(folder.folder_id) ?? 0}
            </span>
          </button>
        </div>
        {hasChildren && isExpanded ? (
          <ul className={styles.tree}>
            {children.map((child) => renderFolderNode(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  }

  const loading = folders === null || documents === null;
  const selectionLabel =
    selectedFolderId === null
      ? "All documents"
      : documentFolderPath(folderList, selectedFolderId) || "Documents";
  const dialogTitle =
    dialog === null
      ? ""
      : dialog.kind === "rename"
        ? "Rename folder"
        : dialog.parentId === null
          ? "New folder"
          : "New subfolder";

  return (
    <section
      className={styles.root}
      aria-label="Documents navigation"
      data-testid="documents-sidebar"
    >
      <div className={styles.header}>
        <h2 className={styles.heading}>Documents</h2>
        <div className={styles.headerActions}>
          <HelpButton
            topic="documents"
            subject="Documents"
            hint="Read and create documents, open saved documents, and organize folders."
          />
          <div className={styles.menuWrap} ref={optionsRef}>
            <button
              ref={optionsButtonRef}
              type="button"
              className={styles.menuButton}
              aria-label="Documents options"
              aria-haspopup="menu"
              aria-expanded={optionsOpen}
              data-testid="documents-options-menu"
              onClick={() => {
                if (optionsOpen) {
                  setOptionsOpen(false);
                  return;
                }
                const rect = optionsButtonRef.current?.getBoundingClientRect();
                if (rect) {
                  // Fixed so the narrow sidebar cannot clip the menu;
                  // anchor its left edge to the button so it opens right.
                  const menuWidth = 190;
                  const margin = 8;
                  setOptionsPos({
                    top: rect.bottom + 4,
                    left: Math.max(
                      margin,
                      Math.min(
                        rect.left,
                        window.innerWidth - menuWidth - margin,
                      ),
                    ),
                  });
                }
                setOptionsOpen(true);
              }}
            >
              ⋯
            </button>
            {optionsOpen ? (
              <div
                className={styles.menu}
                role="menu"
                style={optionsPos ?? undefined}
              >
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  data-testid="documents-menu-new-folder"
                  onClick={() => openCreateDialog(selectedFolderId)}
                >
                  <span>New folder</span>
                </button>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={organize}
                  className={styles.menuItem}
                  data-testid="documents-menu-organize"
                  onClick={() => {
                    setOrganize((value) => !value);
                    setOptionsOpen(false);
                  }}
                >
                  <span>Organize folders</span>
                  <span className={styles.menuState}>
                    {organize ? "On" : "Off"}
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className={styles.actions} role="group" aria-label="Documents actions">
        <button
          type="button"
          className={styles.action}
          data-testid="documents-action-read"
          onClick={() => onOpenPanel("documents-read")}
        >
          <span className={styles.actionIcon}>
            <ReadIcon />
          </span>
          Read documents
        </button>
        <button
          type="button"
          className={styles.action}
          data-testid="documents-action-new"
          onClick={onCreateDocument}
        >
          <span className={styles.actionIcon}>
            <NewDocumentIcon />
          </span>
          New document
        </button>
        <button
          type="button"
          className={styles.action}
          data-testid="documents-action-open"
          onClick={onOpenDocuments}
        >
          <span className={styles.actionIcon}>
            <OpenDocumentIcon />
          </span>
          Open documents…
        </button>
        <button
          type="button"
          className={styles.action}
          data-testid="documents-action-browser"
          onClick={() => onOpenPanel("documents-browser")}
        >
          <span className={styles.actionIcon}>
            <BrowserIcon />
          </span>
          Document browser
        </button>
      </div>

      {actionError !== null ? (
        <p className={styles.error} role="alert">
          {actionError}
        </p>
      ) : null}

      {loadError !== null && loading ? (
        <p className={styles.error} role="alert">
          {loadError}
        </p>
      ) : loading ? (
        <p className={styles.hint}>Loading documents…</p>
      ) : (
        <>
          <section className={styles.section} aria-label="Folders">
            <h3 className={styles.sectionTitle}>Folders</h3>
            {organize ? (
              <p className={styles.hint}>
                Drag folders and documents to move them.
              </p>
            ) : null}
            <ul className={styles.tree} aria-label="Document folders">
              <li>
                <div
                  className={`${styles.row} ${
                    dropTarget === ROOT_DROP_TARGET ? styles.dropActive : ""
                  }`}
                  onDragOver={(event) => handleDragOver(event, null)}
                  onDragLeave={() => {
                    if (dropTarget === ROOT_DROP_TARGET) {
                      setDropTarget(null);
                    }
                  }}
                  onDrop={(event) => handleDrop(event, null)}
                >
                  <span className={styles.chevronSpacer} aria-hidden="true" />
                  <button
                    type="button"
                    className={`${styles.folderButton} ${
                      selectedFolderId === null ? styles.rowSelected : ""
                    }`}
                    aria-current={
                      selectedFolderId === null ? "true" : undefined
                    }
                    data-testid="document-folder-all"
                    onClick={() => onSelectFolder(null)}
                  >
                    <span className={styles.folderIcon}>
                      <FolderIcon open />
                    </span>
                    <span className={styles.name}>All documents</span>
                    <span className={styles.count}>{documentList.length}</span>
                  </button>
                </div>
              </li>
              {tree.map((node) => renderFolderNode(node, 0))}
            </ul>
            {folderList.length === 0 ? (
              <p className={styles.hint}>
                No folders yet. Use the ⋯ menu to create one.
              </p>
            ) : null}
          </section>

          <section className={styles.section} aria-label="Documents list">
            <h3 className={styles.sectionTitle}>{selectionLabel}</h3>
            {selectedDocuments.length === 0 ? (
              <p className={styles.hint}>
                {selectedFolderId === null
                  ? "No documents yet."
                  : "No documents in this folder."}
              </p>
            ) : (
              <ul
                className={styles.docList}
                aria-label="Documents in selection"
              >
                {selectedDocuments.map((document) => (
                  <li key={document.document_id}>
                    <button
                      type="button"
                      className={styles.docButton}
                      data-testid={`document-item-${document.document_id}`}
                      draggable={organize}
                      title={document.title.trim() || "Untitled"}
                      onDragStart={(event) =>
                        handleDocumentDragStart(event, document.document_id)
                      }
                      onDragEnd={resetDrag}
                      onClick={() =>
                        onOpenDocument(
                          document.document_id,
                          document.title,
                        )
                      }
                    >
                      <span className={styles.docIcon} aria-hidden="true">
                        ▤
                      </span>
                      <span className={styles.docText}>
                        <span className={styles.docTitle}>
                          {document.title.trim() || "Untitled"}
                        </span>
                        {selectedFolderId === null ? (
                          <span className={styles.docMeta}>
                            {document.folder_id === null
                              ? "Unfiled"
                              : documentFolderPath(
                                  folderList,
                                  document.folder_id,
                                )}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {folderMenu !== null && menuFolder !== undefined ? (
        <ContextMenu
          x={folderMenu.x}
          y={folderMenu.y}
          label="Folder actions"
          testId="document-folder-menu"
          onClose={() => setFolderMenu(null)}
          items={[
            {
              label: "New subfolder",
              testId: "document-folder-menu-new",
              onSelect: () => openCreateDialog(menuFolder.folder_id),
            },
            {
              label: "Rename…",
              testId: "document-folder-menu-rename",
              onSelect: () => openRenameDialog(menuFolder),
            },
            {
              label: "Move to",
              submenu: [
                {
                  label: "Top level",
                  onSelect: () => {
                    void moveFolder(menuFolder.folder_id, null);
                  },
                },
                ...folderList
                  .filter(
                    (candidate) =>
                      candidate.folder_id !== menuFolder.folder_id &&
                      !descendantFolderIds(
                        folderList,
                        menuFolder.folder_id,
                      ).has(candidate.folder_id),
                  )
                  .map((candidate) => ({
                    label:
                      documentFolderPath(
                        folderList,
                        candidate.folder_id,
                      ) || candidate.name,
                    onSelect: () => {
                      void moveFolder(
                        menuFolder.folder_id,
                        candidate.folder_id,
                      );
                    },
                  })),
              ],
            },
            {
              label: "Delete folder…",
              danger: true,
              testId: "document-folder-menu-delete",
              onSelect: () => {
                setFolderMenu(null);
                setDeleteTarget(menuFolder);
              },
            },
          ]}
        />
      ) : null}

      {dialog !== null ? (
        <div
          className={styles.modalBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setDialog(null);
            }
          }}
        >
          <form
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-label={dialogTitle}
            data-testid="document-folder-dialog"
            onSubmit={(event) => void submitFolderDialog(event)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !busy) {
                event.stopPropagation();
                setDialog(null);
              }
            }}
          >
            <header className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>{dialogTitle}</h2>
              <button
                type="button"
                className={styles.modalClose}
                aria-label="Close folder dialog"
                disabled={busy}
                onClick={() => setDialog(null)}
              >
                ×
              </button>
            </header>
            <label className={styles.modalLabel}>
              Folder name
              <input
                className={styles.modalInput}
                type="text"
                value={dialogName}
                autoFocus
                data-testid="document-folder-name"
                onChange={(event) => setDialogName(event.target.value)}
              />
            </label>
            {dialogError !== null ? (
              <p className={styles.modalError} role="alert">
                {dialogError}
              </p>
            ) : null}
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.modalButton}
                disabled={busy}
                onClick={() => setDialog(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={styles.modalPrimary}
                disabled={busy}
                data-testid="document-folder-save"
              >
                {dialog.kind === "create" ? "Create" : "Rename"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {deleteTarget !== null ? (
        <ConfirmDialog
          confirmation={{
            title: "Delete folder?",
            message:
              `Delete "${deleteTarget.name}"? ` +
              `Its subfolders and documents move to ${
                deleteTarget.parent_id === null
                  ? "the top level"
                  : `"${documentFolderPath(
                      folderList,
                      deleteTarget.parent_id,
                    )}"`
              }; nothing is deleted.`,
            confirmLabel: "Delete folder",
          }}
          busy={busy}
          danger
          testIdPrefix="document-folder-delete"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void confirmDeleteFolder()}
        />
      ) : null}
    </section>
  );
}
