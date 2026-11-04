import { useEffect, useRef, useState, type FormEvent } from "react";

import { ACTIVITY_PANEL, ACTIVITY_TITLE } from "./activities";
import { columnHiddenByWidth, effectiveDeckColumns } from "./deckColumns";
import { DeckTree } from "./DeckTree";
import { createDeckPath, deckPathLabel, parseDeckPath } from "./deckPath";
import type { ActivityId, DeckColumns } from "./layout/schema";
import { useServices } from "./PanelServicesContext";
import type { PanelType } from "./types";
import styles from "./ContextualSidebar.module.css";

export function ContextualSidebar({
  activity,
  hidden,
  width,
  deckColumns,
  onDeckColumnsChange,
  onAddPanel,
  onOpenPalette,
}: {
  activity: ActivityId;
  hidden: boolean;
  width: number;
  deckColumns: DeckColumns;
  onDeckColumnsChange: (next: DeckColumns) => void;
  onAddPanel: (type: PanelType) => void;
  onOpenPalette: () => void;
}) {
  const panelType = ACTIVITY_PANEL[activity];
  const { client, events } = useServices();
  const [deckMenuOpen, setDeckMenuOpen] = useState(false);
  const [organizeDecks, setOrganizeDecks] = useState(false);
  const [newDeckOpen, setNewDeckOpen] = useState(false);
  const [newDeckName, setNewDeckName] = useState("");
  const [newDeckSuggestion, setNewDeckSuggestion] = useState("");
  const [newDeckError, setNewDeckError] = useState<string | null>(null);
  const [creatingDeck, setCreatingDeck] = useState(false);
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const deckMenuRef = useRef<HTMLDivElement | null>(null);
  // Wide-count columns drop as the sidebar narrows; the preferences stay as set.
  const effectiveColumns = effectiveDeckColumns(deckColumns, width);

  useEffect(() => {
    return events.on("deck.selected", ({ deckId }) =>
      setSelectedDeckId(deckId),
    );
  }, [events]);

  function openNewDeck() {
    setDeckMenuOpen(false);
    setNewDeckName("");
    setNewDeckSuggestion("");
    setNewDeckError(null);
    setNewDeckOpen(true);
    const selected = selectedDeckId;
    if (selected === null) {
      return;
    }
    void client
      .listDecks()
      .then((deckList) => {
        const byId = new Map(deckList.map((deck) => [deck.deck_id, deck]));
        const deck = byId.get(selected);
        if (deck) {
          setNewDeckSuggestion(`${deckPathLabel(deck, byId)}::`);
        }
      })
      .catch(() => setNewDeckSuggestion(""));
  }

  function acceptDeckSuggestion() {
    if (newDeckName === "" && newDeckSuggestion !== "") {
      setNewDeckName(newDeckSuggestion);
    }
  }

  function closeNewDeck() {
    if (creatingDeck) {
      return;
    }
    setNewDeckOpen(false);
    setNewDeckError(null);
  }

  function submitNewDeck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parts = parseDeckPath(newDeckName);
    if (parts === null) {
      setNewDeckError(
        "Enter a deck name. Use Name::Subdeck for a subdeck path.",
      );
      return;
    }
    setCreatingDeck(true);
    setNewDeckError(null);
    void (async () => {
      try {
        const [deckList, presets] = await Promise.all([
          client.listDecks(),
          client.listPresets(),
        ]);
        const preset = presets[0];
        if (!preset) {
          setNewDeckError("No scheduling preset is available.");
          return;
        }
        await createDeckPath(client, parts, preset.preset_id, deckList);
        events.emit("decks.changed", {});
        setNewDeckOpen(false);
      } catch (caught) {
        setNewDeckError(
          caught instanceof Error ? caught.message : "Could not create the deck.",
        );
      } finally {
        setCreatingDeck(false);
      }
    })();
  }

  useEffect(() => {
    if (!deckMenuOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!deckMenuRef.current?.contains(event.target as Node)) {
        setDeckMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [deckMenuOpen]);

  useEffect(() => {
    if (activity !== "decks") {
      setDeckMenuOpen(false);
      setOrganizeDecks(false);
    }
  }, [activity]);

  return (
    <aside
      id="contextual-sidebar"
      className={styles.sidebar}
      style={{ width, flexBasis: width }}
      aria-label="Context"
      data-testid="contextual-sidebar"
      hidden={hidden}
    >
      {activity === "decks" ? (
        <section className={styles.section} aria-label="Decks">
          <div className={styles.sectionHeader}>
            <button
              type="button"
              className={styles.overviewLink}
              onClick={() => onAddPanel("overview")}
            >
              Overview
            </button>
            <div className={styles.menuWrap} ref={deckMenuRef}>
              <button
                type="button"
                className={styles.menuButton}
                aria-label="Deck options"
                aria-haspopup="menu"
                aria-expanded={deckMenuOpen}
                onClick={() => setDeckMenuOpen((open) => !open)}
              >
                ⋯
              </button>
              {deckMenuOpen ? (
                <div className={styles.menu} role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.menuItem}
                    onClick={openNewDeck}
                  >
                    <span>New deck</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={organizeDecks}
                    className={styles.menuItem}
                    onClick={() => {
                      setOrganizeDecks((value) => !value);
                      setDeckMenuOpen(false);
                    }}
                  >
                    <span>Organize deck</span>
                    <span className={styles.menuState}>
                      {organizeDecks ? "On" : "Off"}
                    </span>
                  </button>
                  {(["new", "learn", "due"] as const).map((column) => (
                    <button
                      key={column}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={deckColumns[column]}
                      className={styles.menuItem}
                      title={
                        columnHiddenByWidth(
                          deckColumns,
                          effectiveColumns,
                          column,
                        )
                          ? "Hidden while the sidebar is narrow; it returns as it widens."
                          : undefined
                      }
                      onClick={() =>
                        onDeckColumnsChange({
                          ...deckColumns,
                          [column]: !deckColumns[column],
                        })
                      }
                    >
                      <span>
                        {column === "new"
                          ? "New column"
                          : column === "learn"
                            ? "Learn column"
                            : "Due column"}
                      </span>
                      <span className={styles.menuState}>
                        {deckColumns[column]
                          ? effectiveColumns[column]
                            ? "On"
                            : "On · hidden"
                          : "Off"}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          <DeckTree
            organize={organizeDecks}
            columns={deckColumns}
            width={width}
            onColumnsChange={onDeckColumnsChange}
          />
        </section>
      ) : panelType ? (
        <section className={styles.section}>
          <h2 className={styles.heading}>{ACTIVITY_TITLE[activity]}</h2>
          <button
            className={styles.action}
            type="button"
            onClick={() => onAddPanel(panelType)}
          >
            Open{" "}
            {panelType === "notes"
              ? "Notes"
              : panelType === "graphics-statistics"
                ? "graphics statistics"
                : panelType}{" "}
            panel
          </button>
          <button className={styles.action} type="button" onClick={() => onAddPanel("browser")}>
Start a session
          </button>
          <button className={styles.action} type="button" onClick={() => onAddPanel("history")}>
            Session history
          </button>
          <button className={styles.action} type="button" onClick={() => onAddPanel("weighted")}>
            Weighted review
          </button>
          <button className={styles.action} type="button" onClick={() => onAddPanel("planner")}>
            Exam planner
          </button>
          <button className={styles.action} type="button" onClick={() => onAddPanel("settings")}>
            Settings
          </button>
          <button className={styles.action} type="button" onClick={() => onAddPanel("transfer")}>
            Import / export
          </button>
          <button className={styles.action} type="button" onClick={onOpenPalette}>
            Command palette
          </button>
        </section>
      ) : null}
      {newDeckOpen ? (
        <div
          className={styles.modalBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              closeNewDeck();
            }
          }}
        >
          <form
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-label="Create Deck"
            onSubmit={submitNewDeck}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                closeNewDeck();
              }
            }}
          >
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>Create Deck</h2>
              <button
                type="button"
                className={styles.modalClose}
                aria-label="Close"
                onClick={closeNewDeck}
              >
                ×
              </button>
            </div>
            <label className={styles.modalLabel} htmlFor="create-deck-name">
              New deck name:
            </label>
            <input
              id="create-deck-name"
              className={styles.modalInput}
              value={newDeckName}
              onChange={(event) => setNewDeckName(event.target.value)}
              onKeyDown={(event) => {
                if (
                  newDeckName === "" &&
                  newDeckSuggestion !== "" &&
                  (event.key === "Tab" || event.key === "ArrowLeft")
                ) {
                  event.preventDefault();
                  acceptDeckSuggestion();
                }
              }}
              placeholder={newDeckSuggestion || "Parent::Child"}
              autoFocus
            />
            {newDeckError ? (
              <p className={styles.modalError} role="alert">
                {newDeckError}
              </p>
            ) : null}
            <div className={styles.modalActions}>
              <button
                type="submit"
                className={styles.modalPrimary}
                disabled={creatingDeck}
              >
                {creatingDeck ? "Creating…" : "OK"}
              </button>
              <button
                type="button"
                className={styles.modalButton}
                onClick={closeNewDeck}
                disabled={creatingDeck}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </aside>
  );
}
