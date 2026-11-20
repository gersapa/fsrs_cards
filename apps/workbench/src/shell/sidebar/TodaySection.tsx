import type { BrowserCounts } from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { ContextMenu } from "../ContextMenu";
import {
  getOverviewScope,
  subscribeOverviewScope,
  type OverviewScope,
} from "../overviewScope";
import { useServices } from "../PanelServicesContext";
import {
  TODAY_COUNT_WINDOW_HINT,
  TODAY_SEARCHES,
} from "../todaySearches";
import styles from "./Sidebar.module.css";

/** The Today section's body; the stack header supplies its title. */
export function TodaySection() {
  const { client, events } = useServices();
  const [counts, setCounts] = useState<BrowserCounts | null>(null);
  const [scope, setScope] = useState<OverviewScope>(() => getOverviewScope());
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    query: string;
    label: string;
  } | null>(null);

  useEffect(() => {
    return subscribeOverviewScope(() => setScope(getOverviewScope()));
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => {
      client
        .getBrowserCounts()
        .then((next) => {
          if (active) {
            setCounts(next);
          }
        })
        .catch(() => {
          // Keep the previous counts; the rows stay useful without them.
        });
    };
    load();
    const offs = [
      events.on("cards.changed", load),
      events.on("review.submitted", load),
      events.on("review.undone", load),
      events.on("session.ended", load),
      events.on("library.changed", load),
      events.on("decks.changed", load),
      events.on("note.saved", load),
      events.on("note.deleted", load),
    ];
    return () => {
      active = false;
      offs.forEach((off) => off());
    };
  }, [client, events]);

  return (
    <ul className={styles.todayList} aria-label="Today">
      {TODAY_SEARCHES.map((entry) => {
        const count = counts?.today[entry.countKey];
        const active = scope.deckId === null && scope.query === entry.query;
        const title =
          entry.hint ?? (entry.countWindow ? TODAY_COUNT_WINDOW_HINT : undefined);
        return (
          <li key={entry.query}>
            <button
              type="button"
              className={styles.todayRow}
              data-today-query={entry.query}
              data-active={active ? "true" : undefined}
              aria-current={active ? "true" : undefined}
              title={title}
              onClick={() =>
                events.emit("overview.scopeRequested", {
                  deckId: null,
                  query: entry.query,
                  label: `Today: ${entry.label}`,
                })
              }
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu({
                  x: event.clientX,
                  y: event.clientY,
                  query: entry.query,
                  label: entry.label,
                });
              }}
            >
              <span className={styles.todayLabel}>{entry.label}</span>
              <span className={styles.todayCount}>
                {count === undefined ? "" : `(${count})`}
              </span>
            </button>
          </li>
        );
      })}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={`Actions for Today: ${menu.label}`}
          items={[
            {
              label: "Open in Browser",
              onSelect: () =>
                events.emit("browse.searchRequested", { query: menu.query }),
            },
          ]}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </ul>
  );
}
