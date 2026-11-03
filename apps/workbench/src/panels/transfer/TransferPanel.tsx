import type {
  CsvImportReport,
  DeckOut,
  ImportReport,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import { parseCsvHeaders } from "./csvHeaders";
import SAMPLE_CSV from "./sample-cards.csv?raw";
import styles from "./TransferPanel.module.css";

function fieldLabel(name: string): string {
  if (name === "front") {
    return "Front (question)";
  }
  if (name === "correct") {
    return "Correct answer — e.g. (c) or (b)(c)";
  }
  const choice = /^choice_([1-8])$/.exec(name);
  if (choice) {
    return `Choice ${String.fromCharCode(64 + Number(choice[1]))} (${name})`;
  }
  return name;
}

export function TransferPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const initialDeckId =
    instance.type === "transfer" ? instance.config.deckId ?? "" : "";
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [deckId, setDeckId] = useState(initialDeckId);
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
  const [lastImported, setLastImported] = useState(0);

  useEffect(() => {
    let mounted = true;
    Promise.all([client.listDecks(), client.listNoteTypes()])
      .then(([deckList, typeList]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setNoteTypes(typeList);
        setDeckId((current) =>
          deckList.some((deck) => deck.deck_id === current)
            ? current
            : (deckList[0]?.deck_id ?? ""),
        );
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

  useEffect(() => {
    return events.on("transfer.deckRequested", ({ deckId: requested }) => {
      setDeckId(requested);
    });
  }, [events]);

  const selectedType = useMemo(
    () => noteTypes.find((type) => type.key === noteTypeKey),
    [noteTypeKey, noteTypes],
  );
  const csvHeaders = useMemo(
    () => parseCsvHeaders(csvText, delimiter),
    [csvText, delimiter],
  );
  const headerListId = `csv-headers-${instance.id}`;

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

  function announceImported(count: number) {
    setLastImported(count);
    if (count > 0) {
      events.emit("library.changed", { imported: count });
    }
  }

  async function exportJson() {
    setBusy(true);
    setError(null);
    setReport(null);
    setLastImported(0);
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
    setLastImported(0);
    try {
      const payload = JSON.parse(jsonText) as Record<string, unknown>;
      const result: ImportReport = await client.importJson(payload);
      const imported = result.counts.cards ?? 0;
      setReport(
        `Imported ${Object.entries(result.counts)
          .map(([key, value]) => `${value} ${key}`)
          .join(", ")}.`,
      );
      announceImported(imported);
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
    setLastImported(0);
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
    setLastImported(0);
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
      announceImported(result.imported);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "CSV import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function loadCsvFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      setCsvText(text);
      if (file.name.toLowerCase().endsWith(".tsv")) {
        setDelimiter("\t");
      }
      setError(null);
      setReport(`Loaded ${file.name}.`);
      setLastImported(0);
    } catch {
      setError("Could not read the CSV file.");
    }
  }

  async function loadJsonFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    try {
      setJsonText(await file.text());
      setError(null);
      setReport(`Loaded ${file.name}.`);
      setLastImported(0);
    } catch {
      setError("Could not read the JSON file.");
    }
  }

  function loadSampleCsv() {
    setCsvText(SAMPLE_CSV);
    setDelimiter(",");
    setNoteTypeKey("basic");
    setFieldMapping({ front: "front", back: "back" });
    setTagsColumn("tags");
    setPriorityColumn("priority");
    setError(null);
    setReport("Sample questions loaded. Choose a deck and click Import CSV.");
    setLastImported(0);
  }

  return (
    <section className={styles.panel} data-testid="transfer-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <h1>Import / export</h1>
        <p>
          Native JSON preserves content, scheduling, priorities, groups, weights, and
          sessions. JSON import requires an empty library; CSV adds notes to an existing deck.
          JSON is content transfer, not a full library backup; use Settings → Data &amp;
          backups for snapshots.
        </p>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {report ? <p className={styles.message}>{report}</p> : null}
      {lastImported > 0 ? (
        <div className={styles.actions}>
          <button
            className={styles.primary}
            data-testid="review-imported"
            type="button"
            onClick={() => events.emit("review.requested", {})}
          >
            Review these cards
          </button>
        </div>
      ) : null}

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
        <label>
          Choose JSON file
          <input
            accept=".json,application/json"
            data-testid="json-file-input"
            onChange={(event) => void loadJsonFile(event)}
            type="file"
          />
        </label>
        <textarea
          aria-label="JSON payload"
          rows={12}
          value={jsonText}
          placeholder="Exported JSON appears here; paste a payload to restore an empty library."
          onChange={(event) => setJsonText(event.target.value)}
        />
      </section>

      <section className={styles.block}>
        <h2>
          CSV / TSV{" "}
          <HelpButton
            topic="transfer"
            hint="One column per choice; choices start a./b.; the correct column uses (c) or (b)(c)."
            subject="CSV import"
          />
        </h2>
        <div className={styles.actions}>
          <button className={styles.ghost} type="button" onClick={loadSampleCsv} disabled={busy}>
            Load sample CSV
          </button>
          <label>
            Choose CSV/TSV file
            <input
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
              data-testid="csv-file-input"
              onChange={(event) => void loadCsvFile(event)}
              type="file"
            />
          </label>
        </div>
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
            <select value={tagsColumn} onChange={(event) => setTagsColumn(event.target.value)}>
              <option value="">(none)</option>
              {csvHeaders.map((header) => (
                <option key={header} value={header}>
                  {header}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority column
            <select
              value={priorityColumn}
              onChange={(event) => setPriorityColumn(event.target.value)}
            >
              <option value="">(none)</option>
              {csvHeaders.map((header) => (
                <option key={header} value={header}>
                  {header}
                </option>
              ))}
            </select>
          </label>
        </div>

        <datalist id={headerListId}>
          {csvHeaders.map((header) => (
            <option key={header} value={header} />
          ))}
        </datalist>

        {(selectedType?.fields ?? []).map((field) => (
          <label key={field.name}>
            {fieldLabel(field.name)} from header
            <input
              list={headerListId}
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
          placeholder="CSV/TSV text appears here; paste rows or choose a file to import."
          onChange={(event) => setCsvText(event.target.value)}
        />
        <p className={styles.hint}>
          CSV export writes one row per card. Imported cards are NEW and are introduced under
          your preset&apos;s daily new-card limit. For Multiple Choice, map one column per
          choice (cells begin <code>a.</code>, <code>b.</code>, …) and map the correct column to
          <code>correct</code> using <code>(c)</code> or <code>(b)(c)</code>. Choices 1 and 2
          are required; 3–8 may be empty. The <strong>?</strong> icon above explains the format.
        </p>
      </section>
    </section>
  );
}
