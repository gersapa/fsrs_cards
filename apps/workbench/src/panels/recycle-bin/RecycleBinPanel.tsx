import type {
  RecycleBinEntryOut,
  RecycleBinPageOut,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import {
  navigationTarget,
  rangeIds,
  toggleId,
} from "../../shell/rowSelection";
import type { PanelProps } from "../../shell/types";
import { RecycleBinConfirmDialog } from "./RecycleBinConfirmDialog";
import {
  binActions,
  blockedLabel,
  deletedLabel,
  emptyConfirmation,
  entryKey,
  kindLabel,
  pruneSelection,
  purgeConfirmation,
  type RecycleBinConfirm,
  type RecycleBinKindFilter,
} from "./recycleBinModel";
import styles from "./RecycleBinPanel.module.css";

const PAGE_SIZE = 50;

export function RecycleBinPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const panelRef = useRef<HTMLDivElement | null>(null);

  const [kind, setKind] = useState<RecycleBinKindFilter>("all");
  const [query, setQuery] = useState("");
  const [committed, setCommitted] = useState("");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<RecycleBinPageOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<RecycleBinConfirm | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await client.listRecycleBin({
        kind,
        q: committed || undefined,
        limit: PAGE_SIZE,
        offset,
      });
      setPage(result);
      setSelected((current) => pruneSelection(result.entries, current));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load the Recycle Bin.",
      );
    } finally {
      setLoading(false);
    }
  }, [client, committed, kind, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const next = query.trim();
    if (next === committed) {
      // The mount run must not clear a selection made while the first page
      // finished loading.
      return;
    }
    const timer = window.setTimeout(() => {
      setCommitted(next);
      setOffset(0);
      setSelected([]);
      setAnchor(null);
      setFocused(null);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [committed, query]);

  useEffect(() => {
    const refresh = () => {
      void load();
    };
    const subscriptions = [
      events.on("recycleBin.changed", refresh),
      events.on("note.deleted", refresh),
      events.on("note.saved", refresh),
      events.on("documents.changed", refresh),
      events.on("cards.changed", refresh),
      events.on("library.changed", refresh),
      events.on("decks.changed", refresh),
    ];
    return () => {
      for (const unsubscribe of subscriptions) {
        unsubscribe();
      }
    };
  }, [events, load]);

  const entries = page?.entries ?? [];
  const keys = useMemo(() => entries.map(entryKey), [entries]);
  const actions = useMemo(
    () => binActions(entries, selected),
    [entries, selected],
  );
  const counts = page?.counts ?? { notes: 0, cards: 0, total: 0, documents: 0 };

  function changeKind(next: RecycleBinKindFilter) {
    setKind(next);
    setOffset(0);
    setSelected([]);
    setAnchor(null);
    setFocused(null);
  }

  function changePage(next: number) {
    setOffset(Math.max(0, next));
    setSelected([]);
    setAnchor(null);
    setFocused(null);
  }

  function selectRow(
    key: string,
    event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    setFocused(key);
    if (event.shiftKey) {
      const range = rangeIds(keys, anchor ?? key, key);
      setSelected(range ?? [key]);
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      setSelected((current) => toggleId(current, key));
      setAnchor(key);
      return;
    }
    setSelected([key]);
    setAnchor(key);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLTableElement>) {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      requestPurge();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      setSelected(keys);
      setAnchor(keys[0] ?? null);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setSelected([]);
      setAnchor(null);
      setFocused(null);
      return;
    }
    if (event.key === " ") {
      if (!focused) return;
      event.preventDefault();
      setSelected((current) => toggleId(current, focused));
      setAnchor(focused);
      return;
    }
    const target = navigationTarget({
      key: event.key,
      shiftKey: event.shiftKey,
      controlKey: event.ctrlKey || event.metaKey,
      index: focused ? keys.indexOf(focused) : -1,
      count: keys.length,
      pageStep: 10,
    });
    if (!target) return;
    event.preventDefault();
    const key = keys[target.index];
    if (!key) return;
    setFocused(key);
    if (target.mode === "select") {
      setSelected([key]);
      setAnchor(key);
    } else if (target.mode === "extend") {
      const range = rangeIds(keys, anchor ?? key, key);
      if (range) setSelected(range);
    }
  }

  function requestPurge() {
    if (!actions.canPurge) return;
    setConfirm({
      kind: "purge",
      noteIds: actions.noteIds,
      cardIds: actions.cardIds,
      documentIds: actions.documentIds,
    });
  }

  function requestEmpty() {
    if (counts.total === 0) return;
    setConfirm({
      kind: "empty",
      notes: counts.notes,
      cards: counts.cards,
      documents: counts.documents ?? 0,
    });
  }

  function finishMutation() {
    setSelected([]);
    setAnchor(null);
    setFocused(null);
    setConfirm(null);
    events.emit("cards.changed", {});
    void load();
  }

  async function runRestore() {
    const noteIds = actions.restoreNoteIds;
    const cardIds = actions.restoreCardIds;
    const documentIds = actions.restoreDocumentIds;
    if (
      noteIds.length === 0 &&
      cardIds.length === 0 &&
      documentIds.length === 0
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let restoredNotes = 0;
      let restoredCards = 0;
      let restoredDocuments = 0;
      if (noteIds.length > 0) {
        const result = await client.restoreRecycleNotes(noteIds);
        restoredNotes = result.restored.length;
        restoredCards += result.restored_cards;
        for (const id of result.restored) {
          events.emit("note.saved", { noteId: id });
        }
        events.emit("recycleBin.changed", {
          kind: "note",
          ids: result.restored,
          action: "restored",
        });
      }
      if (cardIds.length > 0) {
        const result = await client.restoreRecycleCards(cardIds);
        restoredCards += result.restored_cards;
        events.emit("recycleBin.changed", {
          kind: "card",
          ids: result.restored,
          action: "restored",
        });
      }
      if (documentIds.length > 0) {
        const result = await client.restoreRecycleDocuments(documentIds);
        restoredDocuments = result.restored.length;
        events.emit("recycleBin.changed", {
          kind: "document",
          ids: result.restored,
          action: "restored",
        });
        for (const id of result.restored) {
          events.emit("documents.changed", { documentId: id });
        }
      }
      setMessage(
        `Restored ${restoredNotes} note${restoredNotes === 1 ? "" : "s"}, ` +
          `${restoredCards} card${restoredCards === 1 ? "" : "s"}, and ` +
          `${restoredDocuments} document${restoredDocuments === 1 ? "" : "s"}.`,
      );
      finishMutation();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not restore the selected items.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function runPurge(
    noteIds: string[],
    cardIds: string[],
    documentIds: string[],
  ) {
    setBusy(true);
    setError(null);
    try {
      let notes = 0;
      let cards = 0;
      let documents = 0;
      let logs = 0;
      if (noteIds.length > 0) {
        const result = await client.purgeRecycleNotes(noteIds);
        notes += result.purged.length;
        cards += result.purged_cards;
        logs += result.review_logs_deleted;
        for (const id of result.purged) {
          events.emit("note.deleted", { noteId: id });
        }
        events.emit("recycleBin.changed", {
          kind: "note",
          ids: result.purged,
          action: "purged",
        });
      }
      if (cardIds.length > 0) {
        const result = await client.purgeRecycleCards(cardIds);
        cards += result.purged_cards;
        logs += result.review_logs_deleted;
        events.emit("recycleBin.changed", {
          kind: "card",
          ids: result.purged,
          action: "purged",
        });
      }
      if (documentIds.length > 0) {
        const result = await client.purgeRecycleDocuments(documentIds);
        documents += result.purged.length;
        events.emit("recycleBin.changed", {
          kind: "document",
          ids: result.purged,
          action: "purged",
        });
      }
      setMessage(
        `Permanently deleted ${notes} note${notes === 1 ? "" : "s"}, ` +
          `${cards} card${cards === 1 ? "" : "s"}, and ` +
          `${documents} document${documents === 1 ? "" : "s"}` +
          (logs > 0 ? `, including ${logs} review record${logs === 1 ? "" : "s"}.` : "."),
      );
      finishMutation();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not permanently delete the selected items.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function runEmpty() {
    setBusy(true);
    setError(null);
    try {
      const result = await client.emptyRecycleBin();
      const removedDocuments = result.documents_purged ?? 0;
      setMessage(
        `Permanently deleted ${result.notes_purged} note${result.notes_purged === 1 ? "" : "s"}, ` +
          `${result.cards_purged} card${result.cards_purged === 1 ? "" : "s"}, and ` +
          `${removedDocuments} document${removedDocuments === 1 ? "" : "s"}` +
          (result.review_logs_deleted > 0
            ? `, including ${result.review_logs_deleted} review record${result.review_logs_deleted === 1 ? "" : "s"}.`
            : "."),
      );
      finishMutation();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not empty the Recycle Bin.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmAction() {
    if (confirm === null) return;
    const pending = confirm;
    setConfirm(null);
    if (pending.kind === "purge") {
      await runPurge(pending.noteIds, pending.cardIds, pending.documentIds);
    } else {
      await runEmpty();
    }
  }

  const confirmation =
    confirm?.kind === "purge"
      ? purgeConfirmation(
          confirm.noteIds.length,
          confirm.cardIds.length,
          confirm.documentIds.length,
        )
      : confirm?.kind === "empty"
        ? emptyConfirmation(confirm.notes, confirm.cards, confirm.documents)
        : null;

  return (
    <section
      className={styles.panel}
      ref={panelRef}
      aria-label="Recycle Bin"
      data-panel-id={instance.id}
      data-testid="recycle-bin-panel"
    >
      <header className={styles.toolbar}>
        <div className={styles.tabs} role="group" aria-label="Recycle Bin view">
          {(
            [
              ["all", "All", counts.total],
              ["notes", "Notes", counts.notes],
              ["cards", "Cards", counts.cards],
              ["documents", "Documents", counts.documents ?? 0],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              className={styles.tab}
              data-testid={`recycle-bin-kind-${value}`}
              aria-pressed={kind === value}
              onClick={() => changeKind(value)}
            >
              {label} ({count})
            </button>
          ))}
        </div>
        <input
          className={styles.search}
          type="search"
          value={query}
          placeholder="Search notes, cards, and documents…"
          aria-label="Search the Recycle Bin"
          data-testid="recycle-bin-search"
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            data-testid="recycle-bin-restore"
            disabled={busy || !actions.canRestore}
            onClick={() => void runRestore()}
          >
            Restore
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            data-testid="recycle-bin-purge"
            disabled={busy || !actions.canPurge}
            onClick={requestPurge}
          >
            Delete permanently…
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            data-testid="recycle-bin-empty"
            disabled={busy || counts.total === 0}
            onClick={requestEmpty}
          >
            Empty Recycle Bin…
          </button>
          <HelpButton
            topic="recycle-bin"
            subject="the Recycle Bin"
            hint="Restore deleted notes, cards, and documents, or permanently erase them."
          />
        </div>
      </header>

      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message !== null ? (
        <p className={styles.message} role="status" aria-live="polite">
          {message}
        </p>
      ) : null}

      <div className={styles.tableWrap}>
        <table
          className={styles.table}
          role="grid"
          aria-multiselectable="true"
          aria-busy={loading}
          onKeyDown={handleKeyDown}
        >
          <thead>
            <tr>
              <th scope="col" className={styles.checkColumn} />
              <th scope="col">Type</th>
              <th scope="col">Title</th>
              <th scope="col">Deck</th>
              <th scope="col">Note / card type</th>
              <th scope="col">Cards</th>
              <th scope="col">Deleted</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading && entries.length === 0 ? (
              <tr>
                <td colSpan={8} className={styles.empty}>
                  Loading…
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={8} className={styles.empty}>
                  {committed
                    ? "No deleted items match this search."
                    : "The Recycle Bin is empty."}
                </td>
              </tr>
            ) : (
              entries.map((entry) => (
                <RecycleRow
                  key={entryKey(entry)}
                  entry={entry}
                  selected={selected.includes(entryKey(entry))}
                  focused={focused === entryKey(entry)}
                  onSelect={selectRow}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      <footer className={styles.footer}>
        <span data-testid="recycle-bin-selection">
          {selected.length} of {counts.total} selected
        </span>
        <span>
          {entries.length === 0
            ? "0 items"
            : `${offset + 1}–${offset + entries.length} of ${page?.total ?? 0}`}
        </span>
        <div className={styles.pager}>
          <button
            type="button"
            className={styles.button}
            disabled={offset === 0 || loading}
            onClick={() => changePage(offset - PAGE_SIZE)}
          >
            Previous
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={
              page === null ||
              offset + PAGE_SIZE >= (page.total ?? 0) ||
              loading
            }
            onClick={() => changePage(offset + PAGE_SIZE)}
          >
            Next
          </button>
        </div>
      </footer>

      {confirmation !== null && confirm !== null ? (
        <RecycleBinConfirmDialog
          confirmation={confirmation}
          busy={busy}
          testIdPrefix={
            confirm.kind === "empty"
              ? "recycle-bin-empty"
              : "recycle-bin-purge"
          }
          container={panelRef.current}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void confirmAction()}
        />
      ) : null}
    </section>
  );
}

function RecycleRow({
  entry,
  selected,
  focused,
  onSelect,
}: {
  entry: RecycleBinEntryOut;
  selected: boolean;
  focused: boolean;
  onSelect(
    key: string,
    event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ): void;
}) {
  const key = entryKey(entry);
  const status = blockedLabel(entry.blocked_reason) ?? "Restorable";
  return (
    <tr
      className={styles.row}
      data-testid={`recycle-row-${entry.kind}-${entry.id}`}
      aria-selected={selected}
      data-focused={focused ? "true" : undefined}
      tabIndex={focused ? 0 : -1}
      onClick={(event) => onSelect(key, event)}
    >
      <td className={styles.checkColumn}>
        <input
          type="checkbox"
          checked={selected}
          aria-label={`Select ${entry.kind} ${entry.title}`}
          onClick={(event) => event.stopPropagation()}
          onChange={() =>
            onSelect(key, { shiftKey: false, ctrlKey: true, metaKey: false })
          }
        />
      </td>
      <td>{kindLabel(entry.kind)}</td>
      <td className={styles.title}>{entry.title || "Untitled"}</td>
      <td>{entry.deck_path || "—"}</td>
      <td>
        {entry.note_type_name ?? "—"}
        {entry.template_name ? ` · ${entry.template_name}` : ""}
      </td>
      <td>{entry.card_count}</td>
      <td>{deletedLabel(entry.deleted_at)}</td>
      <td className={entry.blocked_reason ? styles.blocked : styles.restorable}>
        {status}
      </td>
    </tr>
  );
}
