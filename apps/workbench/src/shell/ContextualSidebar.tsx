import { useEffect, useRef, useState } from "react";

import { ACTIVITY_PANEL, ACTIVITY_TITLE } from "./activities";
import { DeckTree } from "./DeckTree";
import type { ActivityId } from "./layout/schema";
import type { PanelType } from "./types";
import styles from "./ContextualSidebar.module.css";

export function ContextualSidebar({
  activity,
  hidden,
  width,
  onAddPanel,
  onResetLayout,
  onOpenPalette,
}: {
  activity: ActivityId;
  hidden: boolean;
  width: number;
  onAddPanel: (type: PanelType) => void;
  onResetLayout: () => void;
  onOpenPalette: () => void;
}) {
  const panelType = ACTIVITY_PANEL[activity];
  const [deckMenuOpen, setDeckMenuOpen] = useState(false);
  const [organizeDecks, setOrganizeDecks] = useState(false);
  const deckMenuRef = useRef<HTMLDivElement | null>(null);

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
            <h2 className={styles.heading}>Decks</h2>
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
                </div>
              ) : null}
            </div>
          </div>
          <DeckTree organize={organizeDecks} />
        </section>
      ) : panelType ? (
        <section className={styles.section}>
          <h2 className={styles.heading}>{ACTIVITY_TITLE[activity]}</h2>
          <button
            className={styles.action}
            type="button"
            onClick={() => onAddPanel(panelType)}
          >
            Open {panelType === "notes" ? "Notes" : panelType} panel
          </button>
          <button className={styles.action} type="button" onClick={() => onAddPanel("browser")}>
            Browse & start session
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
      <section className={styles.section}>
        <h2 className={styles.heading}>Current slice</h2>
        <p className={styles.note}>
          v1 is complete: sessions in every mode, exam plans with staleness decisions,
          statistics by kind, settings, import/export, and a hosted bearer-auth API over
          PostgreSQL. Plans never change scheduling state.
        </p>
      </section>
      <footer className={styles.footer}>
        <button className={styles.action} type="button" onClick={onResetLayout}>
          Reset layout
        </button>
      </footer>
    </aside>
  );
}
