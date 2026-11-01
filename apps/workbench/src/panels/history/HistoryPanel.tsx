import type { SessionStateOut, SessionSummaryOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./HistoryPanel.module.css";

export function HistoryPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [sessions, setSessions] = useState<SessionSummaryOut[]>([]);
  const [states, setStates] = useState<Record<string, SessionStateOut>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const list = await client.listSessions(20);
      setSessions(list);
      const loaded = await Promise.all(
        list.map(async (session) => [session.session_id, await client.getSession(session.session_id)] as const),
      );
      setStates(Object.fromEntries(loaded));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load session history.");
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
    const off = events.on("session.ended", () => {
      void load();
    });
    return off;
  }, [events, load]);

  return (
    <section className={styles.panel} data-testid="history-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <div>
          <h1>Session history</h1>
          <p>Newest first. Counts reflect planned, reviewed, and skipped items.</p>
        </div>
        <button className={styles.ghost} type="button" onClick={() => void load()}>
          Refresh
        </button>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {loading ? <p className={styles.muted}>Loading…</p> : null}

      <table className={styles.table}>
        <thead>
          <tr>
            <th>Started</th>
            <th>Mode</th>
            <th>Status</th>
            <th>Cards</th>
            <th>Kinds</th>
            <th>Reviewed</th>
            <th>Skipped</th>
            <th>Remaining</th>
            <th>Ended</th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((session) => {
            const state = states[session.session_id];
            return (
              <tr key={session.session_id}>
                <td>{new Date(session.created_at).toLocaleString()}</td>
                <td>{session.mode}</td>
                <td>
                  <span className={styles.status} data-status={session.status}>
                    {session.status}
                  </span>
                </td>
                <td>{state ? state.items.length : "—"}</td>
                <td>
                  {state
                    ? Object.entries(
                        state.items.reduce<Record<string, number>>((counts, item) => {
                          counts[item.source_kind] = (counts[item.source_kind] ?? 0) + 1;
                          return counts;
                        }, {}),
                      )
                        .map(([kind, count]) => `${kind} ${count}`)
                        .join(" · ")
                    : "—"}
                </td>
                <td>{state?.counts.reviewed ?? "—"}</td>
                <td>{state?.counts.skipped ?? "—"}</td>
                <td>{state?.counts.remaining ?? "—"}</td>
                <td>
                  {session.ended_at
                    ? new Date(session.ended_at).toLocaleString()
                    : session.ended_reason ?? "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!loading && sessions.length === 0 ? (
        <p className={styles.muted}>No sessions yet. Start one from Browse &amp; Start.</p>
      ) : null}
    </section>
  );
}
