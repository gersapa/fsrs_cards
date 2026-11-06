import type { SessionSummaryOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildHistoryMenuItems,
  deleteConfirmation,
  endConfirmation,
  pruneSelection,
  purgeConfirmation,
  sessionActions,
} from "../src/panels/history/historyModel";

function session(id: string, status: string): SessionSummaryOut {
  return { session_id: id, status } as unknown as SessionSummaryOut;
}

const active = session("active", "active");
const paused = session("paused", "paused");
const ended = session("ended", "ended");
const abandoned = session("abandoned", "abandoned");
const all = [active, paused, ended, abandoned];

describe("session history action model", () => {
  it("disables every action with no selection", () => {
    expect(sessionActions(all, [])).toEqual({
      activeIds: [],
      pausedIds: [],
      endableIds: [],
      deletableIds: [],
      restorableIds: [],
      purgeableIds: [],
      canPause: false,
      canResume: false,
      canEnd: false,
      canDelete: false,
      canRestore: false,
      canPurge: false,
      resumeId: null,
    });
  });

  it("pauses, ends, and deletes a selected active session", () => {
    expect(sessionActions(all, ["active"])).toEqual({
      activeIds: ["active"],
      pausedIds: [],
      endableIds: ["active"],
      deletableIds: ["active"],
      restorableIds: [],
      purgeableIds: [],
      canPause: true,
      canResume: false,
      canEnd: true,
      canDelete: true,
      canRestore: false,
      canPurge: false,
      resumeId: null,
    });
  });

  it("resumes exactly one paused session", () => {
    expect(sessionActions(all, ["paused"])).toEqual({
      activeIds: [],
      pausedIds: ["paused"],
      endableIds: ["paused"],
      deletableIds: ["paused"],
      restorableIds: [],
      purgeableIds: [],
      canPause: false,
      canResume: true,
      canEnd: true,
      canDelete: true,
      canRestore: false,
      canPurge: false,
      resumeId: "paused",
    });
  });

  it("offers no lifecycle actions for terminal sessions but still deletes them", () => {
    const actions = sessionActions(all, ["ended", "abandoned"]);
    expect(actions.canPause).toBe(false);
    expect(actions.canResume).toBe(false);
    expect(actions.canEnd).toBe(false);
    expect(actions.endableIds).toEqual([]);
    expect(actions.canDelete).toBe(true);
    expect(actions.deletableIds).toEqual(["ended", "abandoned"]);
  });

  it("does not resume when the selection mixes a paused row with another row", () => {
    const actions = sessionActions(all, ["paused", "ended"]);
    expect(actions.canResume).toBe(false);
    expect(actions.resumeId).toBeNull();
    expect(actions.canEnd).toBe(true);
    expect(actions.endableIds).toEqual(["paused"]);
  });

  it("ends active and paused rows and excludes terminal rows", () => {
    const actions = sessionActions(all, ["active", "paused", "ended"]);
    expect(actions.activeIds).toEqual(["active"]);
    expect(actions.pausedIds).toEqual(["paused"]);
    expect(actions.endableIds).toEqual(["active", "paused"]);
    expect(actions.canPause).toBe(true);
    expect(actions.canEnd).toBe(true);
    expect(actions.canResume).toBe(false);
    expect(actions.deletableIds).toEqual(["active", "paused", "ended"]);
  });

  it("does not offer batch resume", () => {
    const secondPaused = session("paused-2", "paused");
    const actions = sessionActions([paused, secondPaused], ["paused", "paused-2"]);
    expect(actions.pausedIds).toEqual(["paused", "paused-2"]);
    expect(actions.canResume).toBe(false);
    expect(actions.canEnd).toBe(true);
  });

  it("offers restore and purge only in the recycle bin", () => {
    const actions = sessionActions(all, ["paused", "ended"], "bin");
    expect(actions.canDelete).toBe(false);
    expect(actions.deletableIds).toEqual([]);
    expect(actions.canRestore).toBe(true);
    expect(actions.restorableIds).toEqual(["paused", "ended"]);
    expect(actions.canPurge).toBe(true);
    expect(actions.purgeableIds).toEqual(["paused", "ended"]);
    expect(actions.canPause).toBe(false);
    expect(actions.canResume).toBe(false);
    expect(actions.canEnd).toBe(false);
    expect(actions.canDelete).toBe(false);
  });

  it("prunes ids that left the page and keeps the rest", () => {
    expect(pruneSelection(["paused", "gone", "active"], all)).toEqual([
      "paused",
      "active",
    ]);
    expect(pruneSelection([], all)).toEqual([]);
  });
});

describe("session history menu and confirmation", () => {
  it("labels a batch End and marks it as dangerous", () => {
    const actions = sessionActions(all, ["active", "paused"]);
    const menu = buildHistoryMenuItems({
      actions,
      selectedCount: 2,
      busy: false,
      view: "history",
    });
    expect(menu.find((item) => item.id === "end")).toMatchObject({
      label: "End 2 sessions…",
      disabled: false,
      danger: true,
      testId: "history-menu-end",
    });
    expect(menu.find((item) => item.id === "resume")?.disabled).toBe(true);
    expect(menu.find((item) => item.id === "pause")?.disabled).toBe(false);
    expect(menu.find((item) => item.id === "delete")).toMatchObject({
      label: "Delete 2 sessions…",
      disabled: false,
      danger: true,
      testId: "history-menu-delete",
    });
  });

  it("uses recycle-bin entries and labels", () => {
    const actions = sessionActions(all, ["paused", "ended"], "bin");
    const menu = buildHistoryMenuItems({
      actions,
      selectedCount: 2,
      busy: false,
      view: "bin",
    });
    expect(menu.map((item) => item.id)).toEqual(["restore", "purge"]);
    expect(menu.find((item) => item.id === "restore")).toMatchObject({
      label: "Restore 2 sessions",
      testId: "history-menu-restore",
    });
    expect(menu.find((item) => item.id === "purge")).toMatchObject({
      label: "Delete 2 sessions permanently…",
      danger: true,
      testId: "history-menu-purge",
    });
  });

  it("disables every menu action while busy", () => {
    const actions = sessionActions(all, ["paused"]);
    const menu = buildHistoryMenuItems({
      actions,
      selectedCount: 1,
      busy: true,
      view: "history",
    });
    expect(menu.every((item) => item.disabled)).toBe(true);
  });

  it("explains why an action is unavailable", () => {
    const actions = sessionActions(all, ["ended"]);
    const menu = buildHistoryMenuItems({
      actions,
      selectedCount: 1,
      busy: false,
      view: "history",
    });
    expect(menu.find((item) => item.id === "end")?.title).toBe(
      "Only running or paused sessions can be ended.",
    );
    expect(menu.find((item) => item.id === "resume")?.title).toBe(
      "Only paused sessions can be resumed.",
    );
  });

  it("builds singular and plural terminal confirmations", () => {
    expect(endConfirmation(1)).toMatchObject({
      title: "End this session?",
      confirmLabel: "End session",
    });
    expect(endConfirmation(3)).toMatchObject({
      title: "End 3 sessions?",
      confirmLabel: "End 3 sessions",
    });
    expect(endConfirmation(2).message).toContain("cannot be resumed");
  });

  it("describes soft delete and permanent purge", () => {
    expect(deleteConfirmation(1)).toMatchObject({
      title: "Move this session to the recycle bin?",
      confirmLabel: "Move to recycle bin",
    });
    expect(deleteConfirmation(2).message).toContain("Review logs");
    expect(purgeConfirmation(2)).toMatchObject({
      title: "Delete 2 sessions permanently?",
      confirmLabel: "Delete 2 permanently",
    });
    expect(purgeConfirmation(1).message).toContain("cannot be undone");
    expect(purgeConfirmation(1).message).toContain("count as normal");
  });
});
