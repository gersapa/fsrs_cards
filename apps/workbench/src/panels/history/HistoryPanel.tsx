import type { SessionStateOut, SessionSummaryOut } from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";

import {
  ContextMenu,
  type ContextMenuCloseReason,
} from "../../shell/ContextMenu";
import { loadDeckLabels } from "../../shell/deckLabels";
import { HelpButton } from "../../shell/HelpButton";
import { ownerWindowOf } from "../../shell/portalTarget";
import { useServices } from "../../shell/PanelServicesContext";
import {
  navigationTarget,
  pageStep,
  rangeIds,
  toggleId,
} from "../../shell/rowSelection";
import {
  describeSession,
  describeSessionScope,
  sessionHasDeckScope,
} from "../../shell/sessionLabel";
import type { PanelProps } from "../../shell/types";
import { HistoryConfirmDialog } from "./HistoryConfirmDialog";
import {
  buildHistoryMenuItems,
  deleteConfirmation,
  endConfirmation,
  pruneSelection,
  purgeConfirmation,
  sessionActions,
  type HistoryAction,
  type HistoryMenuEntry,
  type HistoryView,
} from "./historyModel";
import styles from "./HistoryPanel.module.css";
import { isHistorySelectAll } from "./historyShortcuts";

type SelectionMode = "single" | "toggle" | "range";

type ConfirmKind = "end" | "delete" | "purge";

interface ConfirmState {
  kind: ConfirmKind;
  ids: string[];
}

interface MenuState {
  x: number;
  y: number;
  sessionId: string;
}

export function HistoryPanel({ instance, active = false }: PanelProps) {
  const { client, events } = useServices();
  const [sessions, setSessions] = useState<SessionSummaryOut[]>([]);
  const [states, setStates] = useState<Record<string, SessionStateOut>>({});
  // Deck ids resolve to display paths for the Scope column; fetched once per
  // load, and only when a loaded row is deck-scoped.
  const [deckLabels, setDeckLabels] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [view, setView] = useState<HistoryView>("history");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const anchorRef = useRef<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const panelRef = useRef<HTMLElement | null>(null);
  const loadSeqRef = useRef(0);
  const menuSessionRef = useRef<string | null>(null);
  // Events emitted by this panel must not trigger its own reload; the action
  // already awaits one, and a second 20-row fetch would be wasted work.
  const localEventRef = useRef(false);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const bin = view === "bin";
    try {
      const list = await client.listSessions(20, bin);
      const [loaded, labels] = await Promise.all([
        Promise.all(
          list.map(async (session) => [
            session.session_id,
            await client.getSession(session.session_id, bin),
          ] as const),
        ),
        list.some((session) => sessionHasDeckScope(session.scope))
          ? loadDeckLabels(client)
          : Promise.resolve(new Map<string, string>()),
      ]);
      if (seq !== loadSeqRef.current) {
        return;
      }
      const byId = Object.fromEntries(loaded);
      // getSession reconciles an active set and can complete it. Keep the row
      // status in step with the state that was just read.
      const reconciled = list.map((session) => {
        const state = byId[session.session_id];
        return state && state.session.status !== session.status
          ? state.session
          : session;
      });
      setSessions(reconciled);
      setStates(byId);
      setDeckLabels(labels);
      setSelected((previous) => pruneSelection(previous, reconciled));
      setFocusedId((previous) =>
        previous && reconciled.some((session) => session.session_id === previous)
          ? previous
          : reconciled[0]?.session_id ?? null,
      );
      anchorRef.current =
        anchorRef.current &&
        reconciled.some((session) => session.session_id === anchorRef.current)
          ? anchorRef.current
          : null;
      setError(null);
    } catch (caught) {
      if (seq !== loadSeqRef.current) {
        return;
      }
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load session history.",
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [client, view]);

  const reloadFromEvent = useCallback(() => {
    if (!localEventRef.current) {
      void load();
    }
  }, [load]);

  useEffect(() => {
    void load();
    const offs = [
      events.on("session.started", reloadFromEvent),
      events.on("session.paused", reloadFromEvent),
      events.on("session.ended", reloadFromEvent),
      events.on("session.deleted", reloadFromEvent),
      events.on("session.restored", reloadFromEvent),
      events.on("session.purged", reloadFromEvent),
    ];
    return () => offs.forEach((off) => off());
  }, [events, load, reloadFromEvent]);

  const focusRow = useCallback((id: string) => {
    rowRefs.current.get(id)?.focus({ preventScroll: true });
  }, []);

  const nextFrame = useCallback((run: () => void) => {
    const win = panelRef.current?.ownerDocument.defaultView ?? window;
    win.requestAnimationFrame(run);
  }, []);

  /** Select every loaded row without moving focus or the caret. */
  const selectAllRows = useCallback(() => {
    const ids = sessions.map((session) => session.session_id);
    if (ids.length === 0) {
      return;
    }
    setSelected(ids);
    anchorRef.current = ids[0] ?? null;
  }, [sessions]);

  useEffect(() => {
    if (focusedId) {
      rowRefs.current
        .get(focusedId)
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [focusedId]);

  // Ctrl/Cmd+A is panel-wide while this is the active pane: the table handler
  // wins when a row is focused, and this window listener covers the header,
  // toolbar, and background (including a sidebar button that still has focus
  // after opening the panel).
  useEffect(() => {
    if (!active) {
      return;
    }
    const win = ownerWindowOf(panelRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        !isHistorySelectAll({
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          defaultPrevented: event.defaultPrevented,
          target,
          ownerDocument: target?.ownerDocument ?? win.document,
        })
      ) {
        return;
      }
      event.preventDefault();
      selectAllRows();
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [active, selectAllRows]);

  const closeMenu = useCallback(
    (reason?: ContextMenuCloseReason) => {
      const id = menuSessionRef.current;
      menuSessionRef.current = null;
      setMenu(null);
      if (reason === "escape" && id) {
        nextFrame(() => focusRow(id));
      }
    },
    [focusRow, nextFrame],
  );

  function emitLocal(run: () => void) {
    localEventRef.current = true;
    try {
      run();
    } finally {
      localEventRef.current = false;
    }
  }

  const ids = sessions.map((session) => session.session_id);
  const actions = sessionActions(sessions, selected, view);
  const menuEntries = buildHistoryMenuItems({
    actions,
    selectedCount: selected.length,
    busy,
    view,
  });
  const findEntry = (id: HistoryAction): HistoryMenuEntry | undefined =>
    menuEntries.find((candidate) => candidate.id === id);
  const rovingId = focusedId ?? ids[0] ?? null;

  function changeView(next: HistoryView) {
    if (next === view) {
      return;
    }
    setView(next);
    setSessions([]);
    setStates({});
    setDeckLabels(new Map());
    setSelected([]);
    anchorRef.current = null;
    setFocusedId(null);
    setMenu(null);
    setConfirm(null);
    setMessage(null);
    setError(null);
    setLoading(true);
  }

  function selectRow(
    id: string,
    mode: SelectionMode,
    options?: { focus?: boolean },
  ) {
    if (mode === "toggle") {
      setSelected((previous) => toggleId(previous, id));
      anchorRef.current = id;
    } else if (mode === "range") {
      const range = rangeIds(ids, anchorRef.current, id);
      setSelected(range ?? [id]);
      if (range === null) {
        anchorRef.current = id;
      }
    } else {
      setSelected([id]);
      anchorRef.current = id;
    }
    setFocusedId(id);
    if (options?.focus) {
      nextFrame(() => focusRow(id));
    }
  }

  function rowClick(event: ReactMouseEvent, id: string) {
    if (event.shiftKey) {
      selectRow(id, "range");
    } else if (event.ctrlKey || event.metaKey) {
      selectRow(id, "toggle");
    } else {
      selectRow(id, "single");
    }
  }

  function openMenu(id: string, x: number, y: number) {
    if (!selected.includes(id)) {
      setSelected([id]);
      anchorRef.current = id;
    }
    // Do not change focusedId here: its scroll effect could fire while the
    // menu is open, and ContextMenu closes on scroll.
    menuSessionRef.current = id;
    setMenu({ x, y, sessionId: id });
  }

  function rowContextMenu(event: ReactMouseEvent, id: string) {
    event.preventDefault();
    openMenu(id, event.clientX, event.clientY);
  }

  function openMenuAtFocusedRow() {
    const id = focusedId ?? ids[0];
    const row = id ? rowRefs.current.get(id) : null;
    if (!id || !row) {
      return;
    }
    const rect = row.getBoundingClientRect();
    openMenu(id, rect.left + 16, rect.bottom);
  }

  function visiblePageStep(): number {
    const fallback = focusedId
      ? rowRefs.current.get(focusedId)
      : rowRefs.current.get(ids[0] ?? "");
    const rowHeight = fallback?.getBoundingClientRect().height ?? 24;
    return pageStep(panelRef.current?.clientHeight ?? 0, rowHeight);
  }

  function handleTableKeyDown(event: ReactKeyboardEvent<HTMLTableElement>) {
    const target = event.target as HTMLElement | null;
    if (event.altKey || event.nativeEvent.isComposing) {
      return;
    }
    if (
      target?.closest(
        "button, a, input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']",
      )
    ) {
      return;
    }
    if (ids.length === 0) {
      return;
    }
    const activeId =
      focusedId ??
      target?.closest("tr[data-session-id]")?.getAttribute("data-session-id") ??
      null;
    const index = activeId ? ids.indexOf(activeId) : -1;

    if (
      isHistorySelectAll({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        repeat: event.repeat,
        isComposing: event.nativeEvent.isComposing,
        target,
        ownerDocument: target?.ownerDocument ?? null,
      })
    ) {
      event.preventDefault();
      selectAllRows();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (menu) {
        closeMenu("escape");
        return;
      }
      setSelected([]);
      anchorRef.current = null;
      return;
    }
    if (event.key === "Enter") {
      if (view !== "history") {
        return;
      }
      const id = activeId ?? ids[0];
      const row = sessions.find((session) => session.session_id === id);
      if (row?.status === "paused" && !busy) {
        event.preventDefault();
        void resumeSession(row.session_id);
      }
      return;
    }
    if (event.key === " ") {
      if (activeId) {
        event.preventDefault();
        selectRow(activeId, "toggle");
      }
      return;
    }
    if (
      event.key === "ContextMenu" ||
      (event.key === "F10" && event.shiftKey)
    ) {
      event.preventDefault();
      openMenuAtFocusedRow();
      return;
    }

    const move = navigationTarget({
      key: event.key,
      shiftKey: event.shiftKey,
      controlKey: event.ctrlKey || event.metaKey,
      index,
      count: ids.length,
      pageStep: visiblePageStep(),
    });
    if (move === null) {
      return;
    }
    event.preventDefault();
    const id = ids[move.index];
    if (!id) {
      return;
    }
    if (move.mode === "focus") {
      setFocusedId(id);
      nextFrame(() => focusRow(id));
      return;
    }
    selectRow(id, move.mode === "extend" ? "range" : "single", {
      focus: true,
    });
  }

  async function pauseSession(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await client.pauseSession(id);
      emitLocal(() => events.emit("session.paused", { sessionId: id }));
      setMessage("Session paused. It can be resumed later.");
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not pause the session.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function resumeSession(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.resumeSession(id);
      if (next.session.status === "active") {
        emitLocal(() => events.emit("session.started", { sessionId: id }));
        setMessage("Session resumed.");
      } else {
        // Reconciliation emptied the set, so it completed instead.
        emitLocal(() =>
          events.emit("session.ended", {
            sessionId: id,
            status: next.session.status,
          }),
        );
        setMessage("Session completed; nothing was left to review.");
      }
      setSelected([]);
      anchorRef.current = null;
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not resume the session.",
      );
    } finally {
      setBusy(false);
    }
  }

  function requestConfirm(kind: ConfirmKind) {
    const targets =
      kind === "end"
        ? actions.endableIds
        : kind === "delete"
          ? actions.deletableIds
          : actions.purgeableIds;
    if (targets.length > 0) {
      setConfirm({ kind, ids: [...targets] });
    }
  }

  async function endSessions(targets: string[]) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const ended: Array<{ sessionId: string; status: string }> = [];
    let firstError: unknown = null;
    try {
      // Sequential writes avoid SQLite lock contention; a conflict on one
      // session must not stop the rest.
      for (const id of targets) {
        try {
          const next = await client.endSession(id, { reason: "manual" });
          ended.push({ sessionId: id, status: next.session.status });
        } catch (caught) {
          if (firstError === null) {
            firstError = caught;
          }
        }
      }
      if (ended.length > 0) {
        setSelected([]);
        anchorRef.current = null;
        setMessage(
          ended.length === targets.length
            ? `Ended ${ended.length} session${ended.length === 1 ? "" : "s"}.`
            : `Ended ${ended.length} of ${targets.length} sessions.`,
        );
      }
      if (firstError) {
        setError(
          firstError instanceof Error
            ? firstError.message
            : "Could not end every session.",
        );
      }
      await load();
    } finally {
      emitLocal(() => {
        for (const item of ended) {
          events.emit("session.ended", {
            sessionId: item.sessionId,
            status: item.status,
          });
        }
      });
      setConfirm(null);
      setBusy(false);
    }
  }

  async function deleteSessions(targets: string[]) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const deleted: string[] = [];
    let firstError: unknown = null;
    try {
      for (const id of targets) {
        try {
          await client.deleteSession(id);
          deleted.push(id);
        } catch (caught) {
          if (firstError === null) {
            firstError = caught;
          }
        }
      }
      if (deleted.length > 0) {
        setSelected([]);
        anchorRef.current = null;
        setMessage(
          deleted.length === targets.length
            ? `Moved ${deleted.length} session${deleted.length === 1 ? "" : "s"} to the recycle bin.`
            : `Moved ${deleted.length} of ${targets.length} sessions to the recycle bin.`,
        );
      }
      if (firstError) {
        setError(
          firstError instanceof Error
            ? firstError.message
            : "Could not move every session to the recycle bin.",
        );
      }
      await load();
    } finally {
      emitLocal(() => {
        for (const id of deleted) {
          events.emit("session.deleted", { sessionId: id });
        }
      });
      setConfirm(null);
      setBusy(false);
    }
  }

  async function restoreSelected() {
    const targets = actions.restorableIds;
    if (targets.length === 0 || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const restored: string[] = [];
    let firstError: unknown = null;
    try {
      for (const id of targets) {
        try {
          await client.restoreSession(id);
          restored.push(id);
        } catch (caught) {
          if (firstError === null) {
            firstError = caught;
          }
        }
      }
      if (restored.length > 0) {
        setSelected([]);
        anchorRef.current = null;
        setMessage(
          restored.length === targets.length
            ? `Restored ${restored.length} session${restored.length === 1 ? "" : "s"}.`
            : `Restored ${restored.length} of ${targets.length} sessions.`,
        );
      }
      if (firstError) {
        setError(
          firstError instanceof Error
            ? firstError.message
            : "Could not restore every session.",
        );
      }
      await load();
    } finally {
      emitLocal(() => {
        for (const id of restored) {
          events.emit("session.restored", { sessionId: id });
        }
      });
      setBusy(false);
    }
  }

  async function purgeSessions(targets: string[]) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const purged: string[] = [];
    let firstError: unknown = null;
    try {
      for (const id of targets) {
        try {
          await client.purgeSession(id);
          purged.push(id);
        } catch (caught) {
          if (firstError === null) {
            firstError = caught;
          }
        }
      }
      if (purged.length > 0) {
        setSelected([]);
        anchorRef.current = null;
        setMessage(
          purged.length === targets.length
            ? `Deleted ${purged.length} session${purged.length === 1 ? "" : "s"} permanently.`
            : `Deleted ${purged.length} of ${targets.length} sessions permanently.`,
        );
      }
      if (firstError) {
        setError(
          firstError instanceof Error
            ? firstError.message
            : "Could not delete every session permanently.",
        );
      }
      await load();
    } finally {
      emitLocal(() => {
        for (const id of purged) {
          events.emit("session.purged", { sessionId: id });
        }
      });
      setConfirm(null);
      setBusy(false);
    }
  }

  const confirmation =
    confirm === null
      ? null
      : confirm.kind === "end"
        ? endConfirmation(confirm.ids.length)
        : confirm.kind === "delete"
          ? deleteConfirmation(confirm.ids.length)
          : purgeConfirmation(confirm.ids.length);

  async function runConfirmed() {
    if (!confirm) {
      return;
    }
    if (confirm.kind === "end") {
      await endSessions(confirm.ids);
      return;
    }
    if (confirm.kind === "delete") {
      await deleteSessions(confirm.ids);
      return;
    }
    await purgeSessions(confirm.ids);
  }

  function handleAction(action: HistoryAction) {
    if (busy) {
      return;
    }
    if (action === "resume") {
      if (actions.resumeId) {
        void resumeSession(actions.resumeId);
      }
      return;
    }
    if (action === "pause") {
      const id = actions.activeIds[0];
      if (id) {
        void pauseSession(id);
      }
      return;
    }
    if (action === "restore") {
      void restoreSelected();
      return;
    }
    requestConfirm(action);
  }

  const bin = view === "bin";

  return (
    <section
      ref={panelRef}
      className={styles.panel}
      data-testid="history-panel"
      aria-label={instance.title}
    >
      <header className={styles.header}>
        <div>
          <h1>Session history</h1>
          <p>
            {bin
              ? "Newest deletion first. Deleted sessions keep their counts."
              : "Newest first. Counts reflect planned, reviewed, and skipped items."}
          </p>
        </div>
        <div className={styles.headerActions}>
          <button
            className={styles.ghost}
            type="button"
            disabled={busy}
            onClick={() => void load()}
          >
            Refresh
          </button>
          <HelpButton
            topic="history"
            subject="session history"
            hint="Resume, pause, end, delete, and restore session sets."
          />
        </div>
      </header>

      <div className={styles.viewToggle} role="group" aria-label="Session view">
        <button
          className={styles.ghost}
          type="button"
          aria-pressed={!bin}
          data-testid="history-view-history"
          onClick={() => changeView("history")}
        >
          History
        </button>
        <button
          className={styles.ghost}
          type="button"
          aria-pressed={bin}
          data-testid="history-view-bin"
          onClick={() => changeView("bin")}
        >
          Recycle bin
        </button>
      </div>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className={styles.message} role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
      {loading ? <p className={styles.muted}>Loading…</p> : null}

      {sessions.length > 0 ? (
        <div className={styles.toolbar} role="toolbar" aria-label="Session actions">
          <span
            className={styles.selectionCount}
            data-testid="history-selection-count"
          >
            {selected.length === 0
              ? "No sessions selected"
              : `${selected.length} selected`}
          </span>
          {bin ? (
            <>
              <button
                className={styles.ghost}
                type="button"
                data-testid="history-restore"
                disabled={findEntry("restore")?.disabled ?? true}
                title={findEntry("restore")?.title}
                onClick={() => handleAction("restore")}
              >
                Restore
              </button>
              <button
                className={styles.dangerGhost}
                type="button"
                data-testid="history-purge"
                disabled={findEntry("purge")?.disabled ?? true}
                title={findEntry("purge")?.title}
                onClick={() => handleAction("purge")}
              >
                Delete permanently…
              </button>
            </>
          ) : (
            <>
              <button
                className={styles.ghost}
                type="button"
                data-testid="history-resume"
                disabled={findEntry("resume")?.disabled ?? true}
                title={findEntry("resume")?.title}
                onClick={() => handleAction("resume")}
              >
                Resume
              </button>
              <button
                className={styles.ghost}
                type="button"
                data-testid="history-pause"
                disabled={findEntry("pause")?.disabled ?? true}
                title={findEntry("pause")?.title}
                onClick={() => handleAction("pause")}
              >
                Pause
              </button>
              <button
                className={styles.ghost}
                type="button"
                data-testid="history-end"
                disabled={findEntry("end")?.disabled ?? true}
                title={findEntry("end")?.title}
                onClick={() => handleAction("end")}
              >
                End…
              </button>
              <button
                className={styles.dangerGhost}
                type="button"
                data-testid="history-delete"
                disabled={findEntry("delete")?.disabled ?? true}
                title={findEntry("delete")?.title}
                onClick={() => handleAction("delete")}
              >
                Delete…
              </button>
            </>
          )}
          <button
            className={styles.ghost}
            type="button"
            disabled={busy || selected.length === 0}
            onClick={() => {
              setSelected([]);
              anchorRef.current = null;
            }}
          >
            Clear
          </button>
        </div>
      ) : null}
      <p className={styles.hint}>
        {bin
          ? "Deleted sessions stay here until restored or deleted permanently."
          : "Pause keeps a set for later; End closes it permanently; Delete moves it to the recycle bin."}
      </p>

      <div className={styles.tableWrap} data-testid="history-table-wrap">
      <table
        className={styles.table}
        role="grid"
        aria-label="Session history"
        aria-busy={loading || busy}
        aria-multiselectable="true"
        onKeyDown={handleTableKeyDown}
      >
        <thead>
          <tr role="row">
            <th role="columnheader">Started</th>
            <th role="columnheader">Mode</th>
            <th role="columnheader">Scope</th>
            <th role="columnheader">Status</th>
            <th role="columnheader">Cards</th>
            <th role="columnheader">Kinds</th>
            <th role="columnheader">Reviewed</th>
            <th role="columnheader">Skipped</th>
            <th role="columnheader">Remaining</th>
            <th role="columnheader">{bin ? "Deleted" : "Ended"}</th>
            <th role="columnheader" className={styles.actionsHeader}>
              <span className={styles.srOnly}>Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((session) => {
            const state = states[session.session_id];
            const id = session.session_id;
            const isSelected = selected.includes(id);
            const deckLabel = (deckId: string) =>
              deckLabels.get(deckId) ?? null;
            const scopeLabel = describeSessionScope(session.scope, deckLabel);
            return (
              <tr
                key={id}
                role="row"
                ref={(node) => {
                  if (node) {
                    rowRefs.current.set(id, node);
                  } else {
                    rowRefs.current.delete(id);
                  }
                }}
                className={isSelected ? styles.rowSelected : undefined}
                aria-selected={isSelected}
                data-session-id={id}
                tabIndex={id === rovingId ? 0 : -1}
                onFocus={(event) => {
                  if (event.target === event.currentTarget) {
                    setFocusedId(id);
                  }
                }}
                onClick={(event) => rowClick(event, id)}
                onDoubleClick={() => {
                  if (!bin && session.status === "paused" && !busy) {
                    void resumeSession(id);
                  }
                }}
                onContextMenu={(event) => rowContextMenu(event, id)}
              >
                <td role="gridcell">
                  {new Date(session.created_at).toLocaleString()}
                </td>
                <td role="gridcell">{session.mode}</td>
                <td role="gridcell" title={scopeLabel}>
                  <span className={styles.scopeLabel}>{scopeLabel}</span>
                </td>
                <td role="gridcell">
                  <span className={styles.status} data-status={session.status}>
                    {session.status}
                  </span>
                </td>
                <td role="gridcell">{state ? state.items.length : "—"}</td>
                <td role="gridcell">
                  {state
                    ? Object.entries(
                        state.items.reduce<Record<string, number>>(
                          (counts, item) => {
                            counts[item.source_kind] =
                              (counts[item.source_kind] ?? 0) + 1;
                            return counts;
                          },
                          {},
                        ),
                      )
                        .map(([kind, count]) => `${kind} ${count}`)
                        .join(" · ")
                    : "—"}
                </td>
                <td role="gridcell">{state?.counts.reviewed ?? "—"}</td>
                <td role="gridcell">{state?.counts.skipped ?? "—"}</td>
                <td role="gridcell">{state?.counts.remaining ?? "—"}</td>
                <td role="gridcell">
                  {bin
                    ? session.deleted_at
                      ? new Date(session.deleted_at).toLocaleString()
                      : "—"
                    : session.ended_at
                      ? new Date(session.ended_at).toLocaleString()
                      : session.ended_reason ?? "—"}
                </td>
                <td role="gridcell" className={styles.actionsCell}>
                  <button
                    className={styles.rowMenuButton}
                    type="button"
                    tabIndex={-1}
                    aria-haspopup="menu"
                    aria-expanded={menu?.sessionId === id}
                    aria-label={`Session actions for ${describeSession(
                      session,
                      deckLabel,
                    )}, started ${new Date(
                      session.created_at,
                    ).toLocaleString()}`}
                    data-testid={`history-row-menu-${id}`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const rect = event.currentTarget.getBoundingClientRect();
                      openMenu(id, rect.left, rect.bottom);
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                  >
                    ⋯
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!loading && sessions.length === 0 ? (
        <p className={styles.muted}>
          {bin
            ? "Recycle bin is empty."
            : "No sessions yet. Start one from Start Session."}
        </p>
      ) : null}
      </div>

      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Session actions"
          testId="history-row-menu"
          container={panelRef.current}
          onClose={closeMenu}
          items={menuEntries.map((item) => ({
            label: item.label,
            disabled: item.disabled,
            danger: item.danger,
            testId: item.testId,
            title: item.title,
            onSelect: () => handleAction(item.id),
          }))}
        />
      ) : null}

      {confirm && confirmation ? (
        <HistoryConfirmDialog
          confirmation={confirmation}
          busy={busy}
          danger={confirm.kind !== "delete"}
          testIdPrefix={`history-${confirm.kind}`}
          onCancel={() => {
            if (!busy) {
              setConfirm(null);
            }
          }}
          onConfirm={() => void runConfirmed()}
        />
      ) : null}
    </section>
  );
}
