import type {
  CsvImportReport,
  DeckOut,
  ImportReport,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import { useEffect, useMemo, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./TransferPanel.module.css";

export function TransferPanel({ instance }: PanelProps) {
  const { client } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [deckId, setDeckId] = useState("");
  const [delimiter, setDelimiter] = useState(",");
  const [jsonText, setJsonText] = useState("");
  const [csvText, setCsvText] = useState("");
  const [noteTypeKey, setNoteTypeKey] = useState("basic");
  const [fieldMapping, setFieldMapping] = useState<Record<string, string>>({});
  const [tagsColumn, setTagsColumn] = useState("");
  const [priorityColumn, setPriorityColumn] = useState("");
  const [report, setReport] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    Promise.all([client.listDecks(), client.listNoteTypes()])
      .then(([deckList, typeList]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setNoteTypes(typeList);
        setDeckId(deckList[0]?.deck_id ?? "");
        setNoteTypeKey(typeList[0]?.key ?? "basic");
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setError(caught instanceof Error ? caught.message : "Could not load the library.");
        }
      });
    return () => {
      mounted = false;
    };
  }, [client]);

  const selectedType = useMemo(
    () => noteTypes.find((type) => type.key === noteTypeKey),
    [noteTypeKey, noteTypes],
  );

  useEffect(() => {
    if (!selectedType) {
      return;
    }
    setFieldMapping((current) => {
      const next: Record<string, string> = {};
      for (const field of selectedType.fields) {
        next[field.name] = current[field.name] ?? field.name;
      }
      return next;
    });
  }, [selectedType]);

  async function exportJson() {
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const payload = await client.exportJson();
      setJsonText(JSON.stringify(payload, null, 2));
      setReport("Library exported as JSON.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }

  async function importJson() {
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const payload = JSON.parse(jsonText) as Record<string, unknown>;
      const result: ImportReport = await client.importJson(payload);
      setReport(
        `Imported ${Object.entries(result.counts)
          .map(([key, value]) => `${value} ${key}`)
          .join(", ")}.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const content = await client.exportCsv({
        deckId: deckId || undefined,
        delimiter,
      });
      setCsvText(content);
      setReport("CSV exported.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "CSV export failed.");
    } finally {
      setBusy(false);
    }
  }

  async function importCsv() {
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      if (!deckId) {
        throw new Error("Choose a deck for imported notes.");
      }
      const result: CsvImportReport = await client.importCsv({
        content: csvText,
        note_type: noteTypeKey,
        deck_id: deckId,
        field_mapping: fieldMapping,
        delimiter,
        tags_column: tagsColumn || null,
        priority_column: priorityColumn || null,
        option_columns: [],
      });
      setReport(
        `Imported ${result.imported} row(s)` +
          (result.errors.length
            ? `; ${result.errors.length} row error(s): ` +
              result.errors
                .map((item) => `row ${item.row}: ${item.message}`)
                .join("; ")
            : "."),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "CSV import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} data-testid="transfer-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <h1>Import / export</h1>
        <p>
          Native JSON preserves content, scheduling, priorities, groups, weights, and
          sessions. JSON import requires an empty library; CSV adds notes to an existing deck.
        </p>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {report ? <p className={styles.message}>{report}</p> : null}

      <section className={styles.block}>
        <h2>Native JSON</h2>
        <div className={styles.actions}>
          <button className={styles.primary} type="button" onClick={() => void exportJson()} disabled={busy}>
            Export library
          </button>
          <button className={styles.ghost} type="button" onClick={() => void importJson()} disabled={busy}>
            Import payload
          </button>
        </div>
        <textarea
          aria-label="JSON payload"
          rows={12}
          value={jsonText}
          placeholder="Exported JSON appears here; paste a payload to restore an empty library."
          onChange={(event) => setJsonText(event.target.value)}
        />
      </section>

      <section className={styles.block}>
        <h2>CSV / TSV</h2>
        <div className={styles.row}>
          <label>
            Deck
            <select value={deckId} onChange={(event) => setDeckId(event.target.value)}>
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deck.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Delimiter
            <select
              value={delimiter}
              onChange={(event) => setDelimiter(event.target.value)}
            >
              <option value=",">Comma</option>
              <option value={"\t"}>Tab</option>
            </select>
          </label>
          <label>
            Note type
            <select
              value={noteTypeKey}
              onChange={(event) => setNoteTypeKey(event.target.value)}
            >
              {noteTypes.map((type) => (
                <option key={type.key} value={type.key}>
                  {type.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tags column
            <input value={tagsColumn} onChange={(event) => setTagsColumn(event.target.value)} />
          </label>
          <label>
            Priority column
            <input
              value={priorityColumn}
              onChange={(event) => setPriorityColumn(event.target.value)}
            />
          </label>
        </div>

        {(selectedType?.fields ?? []).map((field) => (
          <label key={field.name}>
            Field “{field.name}” from header
            <input
              value={fieldMapping[field.name] ?? ""}
              onChange={(event) =>
                setFieldMapping((current) => ({
                  ...current,
                  [field.name]: event.target.value,
                }))
              }
            />
          </label>
        ))}

        <div className={styles.actions}>
          <button className={styles.primary} type="button" onClick={() => void exportCsv()} disabled={busy}>
            Export CSV
          </button>
          <button className={styles.ghost} type="button" onClick={() => void importCsv()} disabled={busy}>
            Import CSV
          </button>
        </div>
        <textarea
          aria-label="CSV payload"
          rows={12}
          value={csvText}
          placeholder="CSV/TSV text appears here; paste rows to import."
          onChange={(event) => setCsvText(event.target.value)}
        />
        <p className={styles.hint}>
          CSV export writes one row per card. Multiple-choice option columns are available
          through the HTTP API; the editor imports single-field content types for now.
        </p>
      </section>
    </section>
  );
}
