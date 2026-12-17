import { useEffect, useRef, useState, type FormEvent } from "react";

import { ACTIVITY_PANEL, ACTIVITY_TITLE, ACTIVITY_WINDOWS } from "./activities";
import { columnHiddenByWidth, effectiveDeckColumns } from "./deckColumns";
import { PANEL_REGISTRY } from "./panelRegistry";
import { DocumentSidebar } from "./documentTree/DocumentSidebar";
import { DecksPane } from "./deckTree/DecksPane";
import { DeckTreeProvider } from "./deckTree/DeckTreeProvider";
import { PinnedDecksPane } from "./deckTree/PinnedDecksPane";
import { PinnedSectionMenuButton } from "./deckTree/PinnedSectionMenuButton";
import { createDeckPath, deckPathLabel, parseDeckPath } from "./deckPath";
import { HelpButton } from "./HelpButton";
import type { ActivityId, DeckColumns } from "./layout/schema";
import { useServices } from "./PanelServicesContext";
import { SidebarActions } from "./sidebar/SidebarActions";
import {
  SidebarStack,
  type SidebarStackHandle,
} from "./sidebar/SidebarStack";
import { StudyModeHeader } from "./sidebar/StudyModeHeader";
import { TagsSection } from "./sidebar/TagsSection";
import { TodaySection } from "./sidebar/TodaySection";
import type { PanelType } from "./types";
import styles from "./ContextualSidebar.module.css";

export function ContextualSidebar({
  activity,
  activePanelType,
  hidden,
  width,
  deckColumns,
  onDeckColumnsChange,
  onOpenPanel,
  onOpenPalette,
  selectedDocumentFolderId,
  onSelectDocumentFolder,
  onOpenDocument,
  onCreateDocument,
  onOpenDocuments,
}: {
  activity: ActivityId;
  activePanelType: PanelType | null;
  hidden: boolean;
  width: number;
  deckColumns: DeckColumns;
  onDeckColumnsChange: (next: DeckColumns) => void;
  onOpenPanel: (type: PanelType) => void;
  onOpenPalette: () => void;
  selectedDocumentFolderId: string | null;
  onSelectDocumentFolder: (folderId: string | null) => void;
  onOpenDocument: (documentId: string, title: string) => void;
  onCreateDocument: () => void;
  onOpenDocuments: () => void;
}) {
  const panelType = ACTIVITY_PANEL[activity];
  const { client, events, profilesManaged } = useServices();
  const [deckMenuOpen, setDeckMenuOpen] = useState(false);
  const [deckMenuPos, setDeckMenuPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [organizeDecks, setOrganizeDecks] = useState(false);
  const [newDeckOpen, setNewDeckOpen] = useState(false);
  const [newDeckName, setNewDeckName] = useState("");
  const [newDeckSuggestion, setNewDeckSuggestion] = useState("");
  const [newDeckError, setNewDeckError] = useState<string | null>(null);
  const [creatingDeck, setCreatingDeck] = useState(false);
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const deckMenuRef = useRef<HTMLDivElement | null>(null);
  const deckMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const stackRef = useRef<SidebarStackHandle>(null);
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
      data-activity={activity}
      hidden={hidden}
    >
      {activity === "decks" ? (
        <section
          className={`${styles.section} ${styles.decksSection}`}
          aria-label="Deck navigation"
        >
          <StudyModeHeader
            deckMenu={
              <div className={styles.menuWrap} ref={deckMenuRef}>
                <HelpButton
                  topic="decks"
                  subject="Decks"
                  hint="Deck rows, New/Learn/Due, Today, and the deck actions menu."
                />
                <button
                  ref={deckMenuButtonRef}
                  type="button"
                  className={styles.menuButton}
                  aria-label="Deck options"
                  aria-haspopup="menu"
                  aria-expanded={deckMenuOpen}
                  onClick={() => {
                    if (deckMenuOpen) {
                      setDeckMenuOpen(false);
                      return;
                    }
                    const rect =
                      deckMenuButtonRef.current?.getBoundingClientRect();
                    if (rect) {
                      // Fixed so the narrow sidebar cannot clip the menu;
                      // anchor its left edge to the button so it opens right.
                      const menuWidth = 190;
                      const margin = 8;
                      setDeckMenuPos({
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
                    setDeckMenuOpen(true);
                  }}
                >
                  ⋯
                </button>
                {deckMenuOpen ? (
                  <div
                    className={styles.menu}
                    role="menu"
                    style={deckMenuPos ?? undefined}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      data-testid="deck-menu-open-overview"
                      onClick={() => {
                        setDeckMenuOpen(false);
                        onOpenPanel("overview");
                      }}
                    >
                      <span>Open Overview panel</span>
                    </button>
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
                      <span>Organize decks</span>
                      <span className={styles.menuState}>
                        {organizeDecks ? "On" : "Off"}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      data-testid="deck-menu-collapse-sections"
                      onClick={() => {
                        stackRef.current?.collapseAll();
                        setDeckMenuOpen(false);
                      }}
                    >
                      <span>Collapse all sections</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      data-testid="deck-menu-expand-sections"
                      onClick={() => {
                        stackRef.current?.expandAll();
                        setDeckMenuOpen(false);
                      }}
                    >
                      <span>Expand all sections</span>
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
            }
          />
          <SidebarActions />
          <DeckTreeProvider
            organize={organizeDecks}
            columns={deckColumns}
            width={width}
            onColumnsChange={onDeckColumnsChange}
          >
            <SidebarStack
              ref={stackRef}
              hidden={organizeDecks ? ["pinned"] : []}
              panes={{
                pinned: <PinnedDecksPane />,
                decks: <DecksPane />,
                tags: <TagsSection />,
                today: <TodaySection />,
              }}
              menus={{ pinned: <PinnedSectionMenuButton /> }}
            />
          </DeckTreeProvider>
        </section>
      ) : activity === "documents" ? (
        <DocumentSidebar
          selectedFolderId={selectedDocumentFolderId}
          onSelectFolder={onSelectDocumentFolder}
          onOpenDocument={onOpenDocument}
          onCreateDocument={onCreateDocument}
          onOpenDocuments={onOpenDocuments}
          onOpenPanel={onOpenPanel}
        />
      ) : activity === "exam" ? (
        <section className={styles.section}>
          <h2 className={styles.heading}>{ACTIVITY_TITLE[activity]}</h2>
          {ACTIVITY_WINDOWS.exam?.map((window) => (
            <button
              key={window.type}
              className={styles.action}
              type="button"
              data-testid={`exam-window-${window.type}`}
              aria-pressed={activePanelType === window.type}
              onClick={() => onOpenPanel(window.type)}
            >
              {window.label}
            </button>
          ))}
        </section>
      ) : panelType ? (
        <section className={styles.section}>
          <h2 className={styles.heading}>{ACTIVITY_TITLE[activity]}</h2>
          {activity === "home" && profilesManaged ? (
            <button
              className={styles.action}
              type="button"
              data-testid="activity-profiles"
              onClick={() => onOpenPanel("profiles")}
            >
              Profiles…
            </button>
          ) : null}
          <button
            className={styles.action}
            type="button"
            data-testid="activity-open-panel"
            onClick={() => onOpenPanel(panelType)}
          >
            Open {PANEL_REGISTRY[panelType].title} panel
          </button>
          {activity === "statistics" ? (
            <button
              className={styles.action}
              type="button"
              data-testid="statistics-open-fsrs-stats"
              onClick={() => onOpenPanel("fsrs-stats")}
            >
              FSRS Stats
            </button>
          ) : null}
          <button className={styles.action} type="button" onClick={() => onOpenPanel("browser")}>
Start a session
          </button>
          <button className={styles.action} type="button" onClick={() => onOpenPanel("history")}>
            Session history
          </button>
          <button className={styles.action} type="button" onClick={() => onOpenPanel("weighted")}>
            Weighted review
          </button>
          <button className={styles.action} type="button" onClick={() => onOpenPanel("settings")}>
            Settings
          </button>
          <button className={styles.action} type="button" onClick={() => onOpenPanel("transfer")}>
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
