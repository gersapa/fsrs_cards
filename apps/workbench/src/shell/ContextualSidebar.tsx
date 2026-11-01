import type { ActivityId } from "./layout/schema";
import type { PanelType } from "./types";
import styles from "./ContextualSidebar.module.css";

const ACTIVITY_PANEL: Record<ActivityId, PanelType> = {
  home: "welcome",
  library: "notes",
  review: "review",
  statistics: "statistics",
  planner: "planner",
};

export function ContextualSidebar({
  activity,
  onAddPanel,
  onResetLayout,
  onOpenPalette,
}: {
  activity: ActivityId;
  onAddPanel: (type: PanelType) => void;
  onResetLayout: () => void;
  onOpenPalette: () => void;
}) {
  return (
    <aside className={styles.sidebar} aria-label="Context" data-testid="contextual-sidebar">
      <section className={styles.section}>
        <h2 className={styles.heading}>
          {ACTIVITY_PANEL[activity] === "notes"
            ? "Library"
            : ACTIVITY_PANEL[activity] === "review"
              ? "Review"
              : ACTIVITY_PANEL[activity] === "statistics"
                ? "Statistics"
                : ACTIVITY_PANEL[activity] === "planner"
                  ? "Planner"
                  : "Workspace"}
        </h2>
        <button
          className={styles.action}
          type="button"
          onClick={() => onAddPanel(ACTIVITY_PANEL[activity])}
        >
          Open {ACTIVITY_PANEL[activity] === "notes" ? "Notes" : ACTIVITY_PANEL[activity]} panel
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
