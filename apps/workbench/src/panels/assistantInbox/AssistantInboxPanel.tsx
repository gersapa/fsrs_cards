import type {
  DeckOut,
  InboxSummaryOut,
  ProposalBatchOut,
  ProposalItemOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useState } from "react";

import { deckDisplayPath } from "../../shell/deckPath";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./AssistantInboxPanel.module.css";

function fieldPreview(item: ProposalItemOut): Array<[string, string]> {
  const fields = item.payload?.fields;
  if (typeof fields !== "object" || fields === null) {
    return [];
  }
  return Object.entries(fields as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .filter(([, value]) => value.trim() !== "")
    .slice(0, 6);
}

interface TagPreview {
  mode: string;
  tags: string[];
  noteCount: number;
  sample: Array<{ note_id: string; preview: string }>;
}

function tagPreview(item: ProposalItemOut): TagPreview | null {
  const payload = item.payload ?? {};
  if (typeof payload.mode !== "string" || !Array.isArray(payload.tags)) {
    return null;
  }
  const noteIds = Array.isArray(payload.note_ids)
    ? payload.note_ids.filter((id): id is string => typeof id === "string")
    : [];
  const sampleRows = Array.isArray(item.validation?.sample)
    ? (item.validation?.sample as unknown[])
    : [];
  return {
    mode: payload.mode,
    tags: payload.tags.map((tag) => String(tag)),
    noteCount: noteIds.length,
    sample: sampleRows
      .filter(
        (row): row is { note_id: string; preview: string } =>
          typeof row === "object" &&
          row !== null &&
          typeof (row as { note_id?: unknown }).note_id === "string" &&
          typeof (row as { preview?: unknown }).preview === "string",
      )
      .slice(0, 5),
  };
}

interface FieldDiff {
  name: string;
  before: string;
  after: string;
}

/** The changed fields of a rewrite, paired with their pre-proposal values. */
function fieldDiff(item: ProposalItemOut): FieldDiff[] {
  if (item.kind !== "update_fields") {
    return [];
  }
  const after = item.payload?.fields;
  if (typeof after !== "object" || after === null) {
    return [];
  }
  const afterFields = after as Record<string, unknown>;
  const changed = item.payload?.changed;
  const names =
    typeof changed === "object" && changed !== null
      ? Object.keys(changed as Record<string, unknown>)
      : Object.keys(afterFields);
  const beforeFields =
    typeof item.before?.fields === "object" && item.before.fields !== null
      ? (item.before.fields as Record<string, unknown>)
      : {};
  const rows: FieldDiff[] = [];
  for (const name of names) {
    const beforeValue = beforeFields[name];
    const afterValue = afterFields[name];
    if (typeof afterValue !== "string") {
      continue;
    }
    const before = typeof beforeValue === "string" ? beforeValue : "—";
    if (before === afterValue) {
      continue;
    }
    rows.push({ name, before, after: afterValue });
    if (rows.length === 8) {
      break;
    }
  }
  return rows;
}

interface MovePreview {
  noteCount: number;
  destinationPath: string;
  preset: string;
  sample: Array<{ note_id: string; preview: string; deck_path?: string }>;
}

function movePreview(item: ProposalItemOut): MovePreview | null {
  if (item.kind !== "move_notes") {
    return null;
  }
  const validation = item.validation ?? {};
  if (typeof validation.destination_path !== "string") {
    return null;
  }
  const noteIds = Array.isArray(item.payload?.note_ids)
    ? item.payload.note_ids.filter(
        (id): id is string => typeof id === "string",
      )
    : [];
  const sampleRows = Array.isArray(validation.sample)
    ? (validation.sample as unknown[])
    : [];
  return {
    noteCount: noteIds.length,
    destinationPath: validation.destination_path,
    preset:
      typeof validation.destination_preset === "string"
        ? validation.destination_preset
        : "",
    sample: sampleRows
      .filter(
        (row): row is { note_id: string; preview: string } =>
          typeof row === "object" &&
          row !== null &&
          typeof (row as { note_id?: unknown }).note_id === "string" &&
          typeof (row as { preview?: unknown }).preview === "string",
      )
      .slice(0, 5),
  };
}

function deckProposalPath(item: ProposalItemOut): string | null {
  if (item.kind !== "create_deck") {
    return null;
  }
  const path = item.validation?.path;
  return typeof path === "string" ? path : null;
}

/** The note an item targeted, for applied and skipped-after-apply items. */
function itemNoteId(item: ProposalItemOut): string | null {
  if (item.target_note_id) {
    return item.target_note_id;
  }
  const resultNoteId = item.result?.note_id;
  return typeof resultNoteId === "string" ? resultNoteId : null;
}

function statusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

/** Post-approval navigation: open the note a draft created or changed. */
function NoteLink({
  item,
  onOpen,
}: {
  item: ProposalItemOut;
  onOpen: (noteId: string) => void;
}) {
  const noteId = itemNoteId(item);
  if (!noteId) {
    return null;
  }
  if (item.status === "applied") {
    return (
      <button
        type="button"
        className={styles.link}
        onClick={() => onOpen(noteId)}
      >
        {item.kind === "create_notes" ? "Edit the created note" : "Open note"}
      </button>
    );
  }
  if (item.status === "skipped" && item.kind === "create_notes") {
    return (
      <button
        type="button"
        className={styles.link}
        onClick={() => onOpen(noteId)}
      >
        Open existing note
      </button>
    );
  }
  return null;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function AssistantInboxPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [batches, setBatches] = useState<ProposalBatchOut[]>([]);
  const [summary, setSummary] = useState<InboxSummaryOut | null>(null);
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [deckId, setDeckId] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(
    instance.type === "assistant-inbox"
      ? instance.config.batchId ?? null
      : null,
  );
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextBatches, nextSummary, nextDecks] = await Promise.all([
        client.listAssistantProposals({ limit: 200 }),
        client.getAssistantInboxSummary(),
        client.listDecks(),
      ]);
      setBatches(nextBatches);
      setSummary(nextSummary);
      setDecks(nextDecks);
      setStatus("ready");
      setError(null);
    } catch (caught) {
      setStatus("error");
      setError(
        caught instanceof Error ? caught.message : "Could not load the AI Inbox.",
      );
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return events.on("assistant.inboxRequested", ({ batchId: next }) => {
      setBatchId(next);
      if (next) {
        setDeckId(null);
      }
    });
  }, [events]);

  useEffect(() => {
    if (!batchId) {
      return;
    }
    const batch = batches.find((candidate) => candidate.batch_id === batchId);
    const firstDeck = batch?.items[0]?.target_deck_id ?? null;
    if (firstDeck) {
      setDeckId(firstDeck);
    }
  }, [batchId, batches]);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );

  function deckLabel(id: string | null): string {
    if (!id) {
      return "Unknown deck";
    }
    const deck = deckById.get(id);
    return deck ? deckDisplayPath(deck, deckById) : "Unknown deck";
  }

  const visible = useMemo(() => {
    if (batchId) {
      return batches.filter((batch) => batch.batch_id === batchId);
    }
    if (!deckId) {
      return batches;
    }
    return batches.filter((batch) =>
      batch.items.some((item) => item.target_deck_id === deckId),
    );
  }, [batchId, batches, deckId]);

  async function act(
    batch: ProposalBatchOut,
    action: "approve" | "reject" | "undo",
  ) {
    setBusy(batch.batch_id);
    setError(null);
    try {
      if (action === "approve") {
        await client.approveAssistantProposal(batch.batch_id);
      } else if (action === "reject") {
        await client.rejectAssistantProposal(batch.batch_id);
      } else {
        await client.undoAssistantProposal(batch.batch_id);
      }
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The action failed.",
      );
    } finally {
      setBusy(null);
    }
  }

  const pendingTotal = summary?.pending_items ?? 0;

  return (
    <section className={styles.panel} data-testid="assistant-inbox-panel">
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>AI Inbox</h1>
          <p className={styles.subtitle}>
            Drafts wait here until you approve them. Nothing is scheduled before
            approval.
          </p>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => void load()}
            disabled={status === "loading"}
          >
            Refresh
          </button>
          <HelpButton
            topic="assistant"
            subject="AI Inbox"
            hint="Drafts wait here until a human approves them; nothing is scheduled before approval."
          />
        </div>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.layout}>
        <nav className={styles.decks} aria-label="Pending drafts by deck">
          <button
            type="button"
            className={
              deckId === null && !batchId ? styles.deckActive : styles.deck
            }
            onClick={() => {
              setDeckId(null);
              setBatchId(null);
            }}
          >
            <span>All drafts</span>
            <span className={styles.count}>{pendingTotal}</span>
          </button>
          {(summary?.by_deck ?? []).map((deck) => (
            <button
              key={deck.deck_id ?? "unknown"}
              type="button"
              className={
                deckId === deck.deck_id && !batchId
                  ? styles.deckActive
                  : styles.deck
              }
              onClick={() => {
                setDeckId(deck.deck_id);
                setBatchId(null);
              }}
            >
              <span title={deck.deck_path}>{deck.deck_path}</span>
              <span className={styles.count}>{deck.pending_items}</span>
            </button>
          ))}
          {summary && summary.by_deck.length === 0 ? (
            <p className={styles.emptySide}>No drafts are waiting.</p>
          ) : null}
        </nav>

        <div className={styles.list}>
          {status === "loading" ? (
            <p className={styles.empty}>Loading drafts…</p>
          ) : null}
          {status !== "loading" && visible.length === 0 ? (
            <div className={styles.empty}>
              <p>No drafts here.</p>
              <p className={styles.emptyHint}>
                Ask the assistant to draft a question; it will appear in this
                inbox for approval.
              </p>
            </div>
          ) : null}

          {visible.map((batch) => (
            <article
              key={batch.batch_id}
              className={styles.batch}
              data-testid="assistant-proposal"
            >
              <header className={styles.batchHeader}>
                <div>
                  <h2 className={styles.batchTitle}>{batch.title}</h2>
                  <p className={styles.meta}>
                    {batch.items.length} draft
                    {batch.items.length === 1 ? "" : "s"} ·{" "}
                    {formatDate(batch.created_at)}
                    {batch.source_provider
                      ? ` · ${batch.source_provider}`
                      : ""}
                    {batch.source_model ? ` (${batch.source_model})` : ""}
                  </p>
                </div>
                <span
                  className={`${styles.badge} ${styles[`badge_${batch.status}`] ?? ""}`}
                >
                  {statusLabel(batch.status)}
                </span>
              </header>

              <ul className={styles.items}>
                {batch.items.map((item) => (
                  <li key={item.item_id} className={styles.item}>
                    <div className={styles.itemHeader}>
                      <span className={styles.itemLabel}>
                        {item.label ?? "Untitled draft"}
                      </span>
                      <span className={styles.itemStatus}>
                        {statusLabel(item.status)}
                      </span>
                    </div>
                    <p className={styles.itemDeck}>
                      {tagPreview(item)
                        ? "Current selection"
                        : fieldDiff(item).length > 0
                          ? "Rewrite existing note"
                          : movePreview(item)
                            ? `Move to ${movePreview(item)?.destinationPath}`
                            : deckProposalPath(item) !== null
                              ? "New deck"
                              : deckLabel(item.target_deck_id)}
                    </p>
                    {tagPreview(item) ? (
                      <div className={styles.tagProposal}>
                        <p className={styles.tagMode}>
                          {tagPreview(item)?.mode === "add"
                            ? "Add"
                            : tagPreview(item)?.mode === "remove"
                              ? "Remove"
                              : "Replace with"}{" "}
                          {tagPreview(item)?.tags.map((tag) => (
                            <span key={tag} className={styles.tagChip}>
                              {tag}
                            </span>
                          ))}
                        </p>
                        <p className={styles.tagCount}>
                          {tagPreview(item)?.noteCount} note
                          {tagPreview(item)?.noteCount === 1 ? "" : "s"}
                        </p>
                        <ul className={styles.tagSample}>
                          {tagPreview(item)?.sample.map((row) => (
                            <li key={row.note_id}>{row.preview}</li>
                          ))}
                        </ul>
                      </div>
                    ) : fieldDiff(item).length > 0 ? (
                      <div
                        className={styles.fieldDiff}
                        data-testid="assistant-field-diff"
                      >
                        {fieldDiff(item).map((row) => (
                          <div key={row.name} className={styles.diffRow}>
                            <span className={styles.diffName}>{row.name}</span>
                            <p className={styles.diffBefore}>{row.before}</p>
                            <p className={styles.diffAfter}>{row.after}</p>
                          </div>
                        ))}
                        {typeof item.payload?.reason === "string" &&
                        item.payload.reason.trim() !== "" ? (
                          <p className={styles.tagCount}>
                            {String(item.payload.reason)}
                          </p>
                        ) : null}
                      </div>
                    ) : movePreview(item) ? (
                      <div
                        className={styles.tagProposal}
                        data-testid="assistant-move-preview"
                      >
                        <p className={styles.tagCount}>
                          {movePreview(item)?.noteCount} note
                          {movePreview(item)?.noteCount === 1 ? "" : "s"} ·{" "}
                          {movePreview(item)?.destinationPath}
                        </p>
                        <p className={styles.validation} role="note">
                          The destination deck's preset applies to the moved
                          cards: {movePreview(item)?.preset}.
                        </p>
                        <ul className={styles.tagSample}>
                          {movePreview(item)?.sample.map((row) => (
                            <li key={row.note_id}>{row.preview}</li>
                          ))}
                        </ul>
                      </div>
                    ) : deckProposalPath(item) !== null ? (
                      <div
                        className={styles.tagProposal}
                        data-testid="assistant-deck-preview"
                      >
                        <p className={styles.tagCount}>
                          {deckProposalPath(item)}
                        </p>
                        {typeof item.validation?.preset_name === "string" ? (
                          <p className={styles.tagCount}>
                            Preset: {item.validation.preset_name}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <dl className={styles.fields}>
                        {fieldPreview(item).map(([name, value]) => (
                          <div key={name} className={styles.fieldRow}>
                            <dt>{name}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {item.validation?.ok === false ? (
                      <p className={styles.validation} role="note">
                        {String(item.validation.error ?? "This draft is invalid.")}
                      </p>
                    ) : null}
                    {item.validation?.duplicate_note_id ? (
                      <p className={styles.validation} role="note">
                        This looks like an existing note; approval will skip it.
                      </p>
                    ) : null}
                    <NoteLink
                      item={item}
                      onOpen={(noteId) =>
                        events.emit("note.editRequested", { noteId })
                      }
                    />
                  </li>
                ))}
              </ul>

              <footer className={styles.actions}>
                {batch.status === "pending" ? (
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={busy === batch.batch_id}
                    onClick={() => void act(batch, "approve")}
                  >
                    Approve
                  </button>
                ) : null}
                {batch.status === "pending" ||
                batch.status === "needs_fix" ? (
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={busy === batch.batch_id}
                    onClick={() => void act(batch, "reject")}
                  >
                    Reject
                  </button>
                ) : null}
                {batch.status === "applied" ? (
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={busy === batch.batch_id}
                    onClick={() => void act(batch, "undo")}
                  >
                    Undo
                  </button>
                ) : null}
                {batch.error ? (
                  <span className={styles.batchError}>{batch.error}</span>
                ) : null}
              </footer>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
