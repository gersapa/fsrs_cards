import type { ActivityId } from "./layout/schema";
import styles from "./ActivityBar.module.css";

const ACTIVITIES: Array<{ id: ActivityId; label: string; path: string }> = [
  {
    id: "home",
    label: "Home",
    path: "M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1v-9.5Z",
  },
  {
    id: "browse",
    label: "Browse",
    path: "M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm5.4 10.2 4.6 4.6-1.4 1.4-4.6-4.6 1.4-1.4Z",
  },
  {
    id: "decks",
    label: "Decks",
    path: "M12 4 3 9l9 5 9-5-9-5Zm-9 8 9 5 9-5M3 16l9 5 9-5",
  },
  {
    id: "review",
    label: "Review",
    path: "M4 5h16v11H8l-4 4V5Zm4 4h8v2H8V9Zm0 4h5v2H8v-2Z",
  },
  {
    id: "statistics",
    label: "Statistics",
    path: "M5 20V10h3v10H5Zm5 0V4h3v16h-3Zm5 0v-7h3v7h-3Z",
  },
  {
    id: "graphics",
    label: "Graphics statistics",
    path: "M4 20V4m0 16h16M7 16l4-6 3 3 5-8",
  },
  {
    id: "noteTypes",
    label: "Note types",
    path: "M4 4h9v6H4V4Zm0 10h9v6H4v-6Zm13-10h3v16h-3V4Z",
  },
  {
    id: "documents",
    label: "Documents",
    path: "M5 4h9l5 5v11H5V4Zm8 1v5h5M8 12h8M8 15h8M8 18h5",
  },
  {
    id: "simulation",
    label: "Simulation",
    path: "M4 20V4m0 16h16M7 15l3-4 3 3 4-6m0 0h-3m3 0v3",
  },
  {
    id: "exam",
    label: "Exam",
    path: "M3 9.5 12 5l9 4.5-9 4.5-9-4.5Zm3 2.8V16c2.1 1.2 3.9 1.8 6 1.8s3.9-.6 6-1.8v-3.7M21 9.5V15",
  },
  {
    id: "recycleBin",
    label: "Recycle Bin",
    path: "M5 7h14M10 4h4l1 3H9l1-3Zm-2 3 1 13h6l1-13M10 11v6m4-6v6",
  },
];

export function ActivityBar({
  active,
  sidebarOpen,
  notesActive,
  mediaActive,
  onSelect,
  onAddNote,
  onOpenNotes,
  onOpenMedia,
  onResetLayout,
}: {
  active: ActivityId;
  sidebarOpen: boolean;
  notesActive: boolean;
  mediaActive: boolean;
  onSelect: (activity: ActivityId) => void;
  onAddNote: () => void;
  onOpenNotes: () => void;
  onOpenMedia: () => void;
  onResetLayout: () => void;
}) {
  return (
    <nav className={styles.bar} aria-label="Activities" data-testid="activity-bar">
      {ACTIVITIES.map((activity) => {
        const isActiveActivity = active === activity.id;
        return (
          <button
            key={activity.id}
            type="button"
            className={styles.item}
            aria-current={isActiveActivity ? "page" : undefined}
            aria-expanded={isActiveActivity ? sidebarOpen : undefined}
            aria-controls={
              isActiveActivity ? "contextual-sidebar" : undefined
            }
            aria-label={activity.label}
            title={activity.label}
            data-testid={`activity-${activity.id}`}
            onClick={() => onSelect(activity.id)}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d={activity.path}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        );
      })}
      <span className={styles.divider} aria-hidden="true" />
      <button
        type="button"
        className={`${styles.item} ${styles.addButton}`}
        aria-label="Add note"
        title="Quick note (Ctrl + Alt + N)"
        aria-keyshortcuts="Control+Alt+N Meta+Alt+N"
        data-testid="add-note-shortcut"
        onClick={onAddNote}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path
            d="M12 8v8M8 12h8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <button
        type="button"
        className={styles.item}
        aria-label="Note Editor"
        title="Note Editor"
        aria-pressed={notesActive}
        data-active={notesActive ? "true" : undefined}
        data-testid="notes-shortcut"
        onClick={onOpenNotes}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M6 3h9l4 4v14H6V3Zm8 1.5V8h3.5M9 12h6M9 15h6M9 18h4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <button
        type="button"
        className={styles.item}
        aria-label="Media Library"
        title="Media Library"
        aria-pressed={mediaActive}
        data-active={mediaActive ? "true" : undefined}
        data-testid="media-shortcut"
        onClick={onOpenMedia}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <rect
            x="3"
            y="5"
            width="18"
            height="14"
            rx="1.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <circle
            cx="8"
            cy="10"
            r="1.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path
            d="m4.5 17 4.5-4.5 3 3 3-3.5 4.5 5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <button
        type="button"
        className={`${styles.item} ${styles.bottom}`}
        aria-label="Reset layout"
        title="Reset layout"
        data-testid="reset-layout"
        onClick={onResetLayout}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4h-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </nav>
  );
}
