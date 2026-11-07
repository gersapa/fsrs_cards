import type { SessionSummaryOut } from "@fsrs-cards/api-client";

/**
 * Pure session-history action model. The generated schema types `status` as a
 * string, so a local union keeps the lifecycle vocabulary explicit while still
 * treating any unknown legacy value as terminal.
 */
export type SessionStatus = "active" | "paused" | "ended" | "abandoned";

export type HistoryView = "history" | "bin";

export type HistoryAction =
  | "resume"
  | "pause"
  | "end"
  | "delete"
  | "restore"
  | "purge";

export interface SessionActions {
  /** Selected sessions the user can pause (at most one is ever active). */
  activeIds: string[];
  pausedIds: string[];
  /** Selected sessions End can close; ended/abandoned rows are excluded. */
  endableIds: string[];
  /** History-view rows Delete can move to the recycle bin (any status). */
  deletableIds: string[];
  /** Recycle-bin rows Restore can return to history. */
  restorableIds: string[];
  /** Recycle-bin rows Purge can remove permanently. */
  purgeableIds: string[];
  canPause: boolean;
  canResume: boolean;
  canEnd: boolean;
  canDelete: boolean;
  canRestore: boolean;
  canPurge: boolean;
  resumeId: string | null;
}

export interface HistoryMenuEntry {
  id: HistoryAction;
  label: string;
  disabled: boolean;
  danger?: boolean;
  testId: string;
  title?: string;
}

function isStatus(
  session: SessionSummaryOut,
  status: SessionStatus,
): boolean {
  return session.status === status;
}

/** Action availability for the current selection, in table order. */
export function sessionActions(
  sessions: readonly SessionSummaryOut[],
  selectedIds: readonly string[],
  view: HistoryView = "history",
): SessionActions {
  const selected = new Set(selectedIds);
  const selectedSessions = sessions.filter((session) =>
    selected.has(session.session_id),
  );
  const ids = selectedSessions.map((session) => session.session_id);
  const inHistory = view === "history";
  const activeIds = inHistory
    ? selectedSessions
        .filter((session) => isStatus(session, "active"))
        .map((session) => session.session_id)
    : [];
  const pausedIds = inHistory
    ? selectedSessions
        .filter((session) => isStatus(session, "paused"))
        .map((session) => session.session_id)
    : [];
  const endableIds = [...activeIds, ...pausedIds];
  // Resume is a single-set action: it pauses whichever set is running.
  const canResume =
    inHistory && selectedSessions.length === 1 && pausedIds.length === 1;
  return {
    activeIds,
    pausedIds,
    endableIds,
    deletableIds: inHistory ? ids : [],
    restorableIds: inHistory ? [] : ids,
    purgeableIds: inHistory ? [] : ids,
    canPause: activeIds.length === 1,
    canResume,
    canEnd: endableIds.length > 0,
    canDelete: inHistory && ids.length > 0,
    canRestore: !inHistory && ids.length > 0,
    canPurge: !inHistory && ids.length > 0,
    resumeId: canResume ? pausedIds[0]! : null,
  };
}

/** Drop selected ids that are no longer in the loaded page. */
export function pruneSelection(
  selectedIds: readonly string[],
  sessions: readonly SessionSummaryOut[],
): string[] {
  const present = new Set(sessions.map((session) => session.session_id));
  return selectedIds.filter((id) => present.has(id));
}

function blockedReason(
  action: HistoryAction,
  actions: SessionActions,
  selectedCount: number,
  busy: boolean,
): string | undefined {
  if (busy) {
    return "Another session action is running.";
  }
  if (selectedCount === 0) {
    return "Select a session first.";
  }
  if (action === "resume" && !actions.canResume) {
    return selectedCount === 1
      ? "Only paused sessions can be resumed."
      : "Select exactly one paused session to resume.";
  }
  if (action === "pause" && !actions.canPause) {
    return "Select the running session to pause it.";
  }
  if (action === "end" && !actions.canEnd) {
    return "Only running or paused sessions can be ended.";
  }
  if (action === "delete" && !actions.canDelete) {
    return "Select a session to move to the recycle bin.";
  }
  if (action === "restore" && !actions.canRestore) {
    return "Select a session in the recycle bin to restore.";
  }
  if (action === "purge" && !actions.canPurge) {
    return "Select a session in the recycle bin to delete permanently.";
  }
  return undefined;
}

/** Menu entries shared by the toolbar and the row/context menu. */
export function buildHistoryMenuItems(input: {
  actions: SessionActions;
  selectedCount: number;
  busy: boolean;
  view: HistoryView;
}): HistoryMenuEntry[] {
  const { actions, selectedCount, busy, view } = input;
  if (view === "bin") {
    const count = actions.restorableIds.length;
    return [
      {
        id: "restore",
        label:
          count > 1 ? `Restore ${count} sessions` : "Restore session",
        disabled: busy || !actions.canRestore,
        testId: "history-menu-restore",
        title: blockedReason("restore", actions, selectedCount, busy),
      },
      {
        id: "purge",
        label:
          count > 1
            ? `Delete ${count} sessions permanently…`
            : "Delete permanently…",
        disabled: busy || !actions.canPurge,
        danger: true,
        testId: "history-menu-purge",
        title: blockedReason("purge", actions, selectedCount, busy),
      },
    ];
  }
  const endCount = actions.endableIds.length;
  const endLabel =
    endCount > 1 ? `End ${endCount} sessions…` : "End session…";
  const deleteCount = actions.deletableIds.length;
  const deleteLabel =
    deleteCount > 1 ? `Delete ${deleteCount} sessions…` : "Delete session…";
  return [
    {
      id: "resume",
      label: "Resume session",
      disabled: busy || !actions.canResume,
      testId: "history-menu-resume",
      title: blockedReason("resume", actions, selectedCount, busy),
    },
    {
      id: "pause",
      label: "Pause session",
      disabled: busy || !actions.canPause,
      testId: "history-menu-pause",
      title: blockedReason("pause", actions, selectedCount, busy),
    },
    {
      id: "end",
      label: endLabel,
      disabled: busy || !actions.canEnd,
      danger: true,
      testId: "history-menu-end",
      title: blockedReason("end", actions, selectedCount, busy),
    },
    {
      id: "delete",
      label: deleteLabel,
      disabled: busy || !actions.canDelete,
      danger: true,
      testId: "history-menu-delete",
      title: blockedReason("delete", actions, selectedCount, busy),
    },
  ];
}

export function endConfirmation(count: number): {
  title: string;
  message: string;
  confirmLabel: string;
} {
  return {
    title: count === 1 ? "End this session?" : `End ${count} sessions?`,
    message:
      "Ended sessions keep their history and counts, but they cannot be resumed. " +
      "Unreviewed cards stay in your collection and rejoin normal study when due.",
    confirmLabel: count === 1 ? "End session" : `End ${count} sessions`,
  };
}

export function deleteConfirmation(count: number): {
  title: string;
  message: string;
  confirmLabel: string;
} {
  return {
    title:
      count === 1
        ? "Move this session to the recycle bin?"
        : `Move ${count} sessions to the recycle bin?`,
    message:
      "They disappear from history and cannot be resumed until restored. " +
      "Running sets are paused first. Review logs and statistics are kept.",
    confirmLabel:
      count === 1 ? "Move to recycle bin" : `Move ${count} sessions`,
  };
}

export function purgeConfirmation(count: number): {
  title: string;
  message: string;
  confirmLabel: string;
} {
  return {
    title:
      count === 1
        ? "Delete this session permanently?"
        : `Delete ${count} sessions permanently?`,
    message:
      "This cannot be undone. The sessions and their planned-card rows are removed. " +
      "Review logs and statistics stay, but ahead/filtered reviews from these " +
      "sessions will count as normal afterward.",
    confirmLabel:
      count === 1 ? "Delete permanently" : `Delete ${count} permanently`,
  };
}
