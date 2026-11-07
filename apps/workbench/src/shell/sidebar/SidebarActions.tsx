import { useServices } from "../PanelServicesContext";
import styles from "./Sidebar.module.css";

function DecksIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 4 3 9l9 5 9-5-9-5Z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 15 9 5 9-5" />
    </svg>
  );
}

function BrowserIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="5" width="16" height="14" rx="1.5" />
      <path d="M4 9h16M9 9v10M15 9v10" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <circle cx="6" cy="12" r="1.4" />
      <circle cx="12" cy="12" r="1.4" />
      <circle cx="18" cy="12" r="1.4" />
    </svg>
  );
}

/** The ChatGPT-style action list at the top of the Decks sidebar. */
export function SidebarActions() {
  const { events } = useServices();
  return (
    <div className={styles.actions} role="group" aria-label="Decks actions">
      <button
        type="button"
        className={styles.action}
        data-testid="decks-action-all"
        onClick={() =>
          events.emit("overview.scopeRequested", {
            deckId: null,
            query: "",
            label: null,
          })
        }
      >
        <span className={styles.actionIcon}>
          <DecksIcon />
        </span>
        All decks
      </button>
      <button
        type="button"
        className={styles.action}
        data-testid="decks-action-browser"
        onClick={() => events.emit("browse.searchRequested", {})}
      >
        <span className={styles.actionIcon}>
          <BrowserIcon />
        </span>
        Browser
      </button>
      <button
        type="button"
        className={styles.action}
        data-testid="decks-action-search"
        onClick={() =>
          events.emit("quickSearch.requested", { focusSearch: true })
        }
      >
        <span className={styles.actionIcon}>
          <SearchIcon />
        </span>
        Search
      </button>
      <button
        type="button"
        className={styles.action}
        disabled
        aria-label="More actions (coming soon)"
        title="Coming soon"
        data-testid="decks-action-more"
      >
        <span className={styles.actionIcon}>
          <MoreIcon />
        </span>
        More
      </button>
    </div>
  );
}
