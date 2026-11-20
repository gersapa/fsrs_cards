import type { DeckOut, NoteTypeOut } from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import {
  takePendingExportIntent,
  type TransferExportIntent,
} from "../../shell/transferExport";
import type { PanelProps } from "../../shell/types";
import { ExportScreen } from "./ExportScreen";
import { ImportScreen } from "./import/ImportScreen";
import {
  TransferTabs,
  transferPanelId,
  transferTabId,
  type TransferTab,
} from "./TransferTabs";
import styles from "./TransferPanel.module.css";

/**
 * One Transfer panel with two top-level tabs. Import is file-first and
 * auto-detects CSV, archives, and UWorld containers. Export is one surface over
 * five formats with a shared scope control and a live summary.
 */
export function TransferPanel({ instance, active = true }: PanelProps) {
  const { client, events } = useServices();
  const initialDeckId =
    instance.type === "transfer" ? instance.config.deckId ?? "" : "";
  const [tab, setTab] = useState<TransferTab>("import");
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [deckRequest, setDeckRequest] = useState({
    deckId: initialDeckId,
    nonce: 0,
  });
  const [exportIntent, setExportIntent] =
    useState<TransferExportIntent | null>(null);
  const [exportNonce, setExportNonce] = useState(0);
  const [referenceEpoch, setReferenceEpoch] = useState(0);

  useEffect(() => {
    let mounted = true;
    Promise.all([client.listDecks(), client.listNoteTypes()])
      .then(([deckList, typeList]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setNoteTypes(typeList);
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not load the library.",
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, [client, referenceEpoch]);

  useEffect(() => {
    const refresh = () => setReferenceEpoch((current) => current + 1);
    const unsubLibrary = events.on("library.changed", refresh);
    const unsubDecks = events.on("decks.changed", refresh);
    return () => {
      unsubLibrary();
      unsubDecks();
    };
  }, [events]);

  useEffect(() => {
    return events.on("transfer.importIntent", ({ deckId }) => {
      setTab("import");
      if (deckId) {
        setDeckRequest((current) => ({
          deckId,
          nonce: current.nonce + 1,
        }));
      }
    });
  }, [events]);

  useEffect(() => {
    return events.on("transfer.exportIntent", (intent) => {
      setTab("export");
      setExportIntent(intent);
      setExportNonce((current) => current + 1);
    });
  }, [events]);

  useEffect(() => {
    const pending = takePendingExportIntent();
    if (pending) {
      setTab("export");
      setExportIntent(pending);
      setExportNonce((current) => current + 1);
    }
  }, []);

  return (
    <section
      className={styles.panel}
      data-testid="transfer-panel"
      aria-label={instance.title}
    >
      <header className={styles.header}>
        <h1>Import / export</h1>
        <p>
          Import one file at a time, or export one of five formats. Import
          detects the format from the file’s contents: CSV/TSV, a collection or
          deck archive, or a UWorld container. Split decks and containers are
          selected by their part01 parent.
        </p>
      </header>

      <TransferTabs active={tab} onChange={setTab} />

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <div
        role="tabpanel"
        id={transferPanelId("import")}
        aria-labelledby={transferTabId("import")}
        hidden={tab !== "import"}
      >
        <ImportScreen
          decks={decks}
          noteTypes={noteTypes}
          requestedDeckId={deckRequest.deckId}
          requestNonce={deckRequest.nonce}
          active={active && tab === "import"}
          onImported={(count) =>
            events.emit("library.changed", { imported: count })
          }
        />
      </div>
      <ExportScreen
        hidden={tab !== "export"}
        decks={decks}
        noteTypes={noteTypes}
        initialDeckId={deckRequest.deckId || initialDeckId}
        intent={exportIntent}
        intentNonce={exportNonce}
      />
    </section>
  );
}
