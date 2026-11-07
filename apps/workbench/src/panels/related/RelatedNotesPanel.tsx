import type {
  RetrievalHitOut,
  RetrievalSearchOut,
  RetrievalStatusOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import { getSearchPrefs } from "../../shell/searchPreferences";
import type { PanelProps } from "../../shell/types";
import styles from "./RelatedNotesPanel.module.css";

function fieldEntries(hit: RetrievalHitOut): Array<[string, string]> {
  return Object.entries(hit.fields)
    .filter(([, value]) => value.trim() !== "")
    .slice(0, 4);
}

export function RelatedNotesPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const initialNoteId =
    instance.type === "related-notes"
      ? instance.config.noteId ?? null
      : null;
  const [noteId, setNoteId] = useState<string | null>(initialNoteId);
  const [status, setStatus] = useState<RetrievalStatusOut | null>(null);
  const [result, setResult] = useState<RetrievalSearchOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [indexing, setIndexing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nextStatus = await client.getRetrievalStatus();
      setStatus(nextStatus);
      if (noteId && nextStatus.available) {
        setResult(
          await client.searchRetrieval({
            note_id: noteId,
            filter: "",
            limit: 20,
          }),
        );
      } else {
        setResult(null);
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load related notes.",
      );
    } finally {
      setLoading(false);
    }
  }, [client, noteId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return events.on("retrieval.relatedRequested", ({ noteId: next }) => {
      if (next) {
        setNoteId(next);
      }
    });
  }, [events]);

  async function indexLibrary() {
    setIndexing(true);
    setError(null);
    try {
      for (let round = 0; round < 200; round += 1) {
        const batch = await client.indexRetrievalBatch(
          getSearchPrefs().indexBatchSize,
        );
        setStatus((current) =>
          current
            ? {
                ...current,
                indexed: batch.indexed,
                total: batch.total,
                stale: batch.remaining,
                coverage: batch.total
                  ? batch.indexed / batch.total
                  : 0,
              }
            : current,
        );
        if (batch.remaining === 0) {
          break;
        }
      }
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not index the library.",
      );
    } finally {
      setIndexing(false);
    }
  }

  const coverage = status?.coverage ?? 0;

  return (
    <section className={styles.panel} data-testid="related-notes-panel">
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Related notes</h1>
          <p className={styles.subtitle}>
            Notes closest to this card in meaning, computed locally from your
            collection.
          </p>
        </div>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => void load()}
          disabled={loading || indexing}
        >
          Refresh
        </button>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {status ? (
        <div className={styles.coverage}>
          <span>
            {status.available
              ? `Indexed ${status.indexed} of ${status.total} notes (${Math.round(
                  coverage * 100,
                )}%)`
              : "Semantic retrieval is off."}
          </span>
          {status.available && status.stale > 0 ? (
            <button
              type="button"
              className={styles.primary}
              disabled={indexing}
              onClick={() => void indexLibrary()}
            >
              {indexing ? "Indexing…" : `Index ${status.stale} note${status.stale === 1 ? "" : "s"}`}
            </button>
          ) : null}
        </div>
      ) : null}

      {!status?.available ? (
        <p className={styles.notice}>
          Download the local multilingual embedding model with{" "}
          <code>scripts/download_embedding_model.py</code> (or place it beside
          this library under{" "}
          <code>models/paraphrase-multilingual-MiniLM-L12-v2</code>), then
          restart the backend. It handles English, Spanish, Portuguese, and
          paraphrased queries on this device and is never sent to a provider.
        </p>
      ) : null}

      {!noteId ? (
        <p className={styles.empty}>
          Select exactly one card in Browse and choose <strong>Related</strong>.
        </p>
      ) : null}

      {loading ? <p className={styles.empty}>Loading related notes…</p> : null}

      {!loading && noteId && status?.available ? (
        result && result.items.length > 0 ? (
          <ul className={styles.results}>
            {result.items.map((hit) => (
              <li key={hit.note_id} className={styles.hit}>
                <div className={styles.hitHeader}>
                  <span className={styles.noteType}>{hit.note_type}</span>
                  <span className={styles.score}>
                    {hit.score.toFixed(3)}
                  </span>
                </div>
                <dl className={styles.fields}>
                  {fieldEntries(hit).map(([name, value]) => (
                    <div key={name} className={styles.fieldRow}>
                      <dt>{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                {hit.tags.length > 0 ? (
                  <p className={styles.tags}>{hit.tags.join(" · ")}</p>
                ) : null}
                <button
                  type="button"
                  className={styles.link}
                  onClick={() =>
                    events.emit("note.editRequested", {
                      noteId: hit.note_id,
                    })
                  }
                >
                  Open note
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>
            No related notes yet. Index the library and try again.
          </p>
        )
      ) : null}
    </section>
  );
}
