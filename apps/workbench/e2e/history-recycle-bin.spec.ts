import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { selectActivity } from "./support/activity";
import {
  cardHistory,
  createCard,
  createDeck,
  deleteSession,
  endAllSessions,
  endSession,
  getActiveSession,
  listRecycleBin,
  pauseSession,
  purgeAllDeletedSessions,
  raiseDailyLimits,
  restoreSession,
  reviewCard,
  startSession,
} from "./support/sessions";

let restoreLimits: (() => Promise<void>) | null = null;
let firstPaused = "";
let secondPaused = "";
let running = "";
let cardId = "";
let deckId = "";

test.beforeEach(async ({ request }) => {
  await endAllSessions(request);
  await purgeAllDeletedSessions(request);
  restoreLimits = await raiseDailyLimits(request);
  const suffix = Date.now();
  deckId = await createDeck(request, `Recycle bin ${suffix}`);
  cardId = await createCard(request, deckId, `Recycle first ${suffix}`);
  await createCard(request, deckId, `Recycle second ${suffix}`);
  firstPaused = await startSession(request, deckId);
  await pauseSession(request, firstPaused);
  secondPaused = await startSession(request, deckId);
  await pauseSession(request, secondPaused);
  running = await startSession(request, deckId);
});

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
  await purgeAllDeletedSessions(request);
  await restoreLimits?.();
  restoreLimits = null;
});

async function openHistory(page: Page): Promise<void> {
  await page.goto("/");
  await selectActivity(page, "Review");
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Session history" })
    .click();
  await expect(page.getByTestId("history-panel")).toBeVisible();
}

function row(page: Page, sessionId: string) {
  return page.locator(`tr[data-session-id="${sessionId}"]`);
}

test("delete moves an active session to the recycle bin and pauses it", async ({
  page,
  request,
}) => {
  await openHistory(page);

  await row(page, running).click();
  await page.getByTestId("history-delete").click();
  const dialog = page.getByTestId("history-delete-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Move this session to the recycle bin?");
  await page.getByTestId("history-delete-confirm").click();

  await expect(row(page, running)).toHaveCount(0);
  const bin = await listRecycleBin(request);
  expect(bin.map((session) => session.session_id)).toContain(running);
  expect(bin.find((session) => session.session_id === running)?.status).toBe(
    "paused",
  );
  expect(await getActiveSession(request)).toBeNull();

  await page.getByTestId("history-view-bin").click();
  await expect(row(page, running)).toBeVisible();
  await expect(
    row(page, running).locator('[data-status="paused"]'),
  ).toBeVisible();
  await expect(page.getByTestId("history-restore")).toBeVisible();
  await expect(page.getByTestId("history-resume")).toHaveCount(0);
});

test("restore returns the paused session to history and it resumes", async ({
  page,
  request,
}) => {
  await deleteSession(request, secondPaused);
  await openHistory(page);
  await page.getByTestId("history-view-bin").click();
  await row(page, secondPaused).click();
  await page.getByTestId("history-restore").click();
  await expect(row(page, secondPaused)).toHaveCount(0);

  await page.getByTestId("history-view-history").click();
  await expect(
    row(page, secondPaused).locator('[data-status="paused"]'),
  ).toBeVisible();
  await row(page, secondPaused).click();
  await page.getByTestId("history-resume").click();
  await expect(page.getByTestId("review-panel")).toBeVisible();
  expect((await getActiveSession(request))?.session.session_id).toBe(
    secondPaused,
  );
});

test("permanent delete removes the session but keeps review logs", async ({
  page,
  request,
}) => {
  await reviewCard(request, running, cardId, 3);
  await deleteSession(request, running);

  await openHistory(page);
  await page.getByTestId("history-view-bin").click();
  await row(page, running).click();
  await page.getByTestId("history-purge").click();
  const dialog = page.getByTestId("history-purge-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("cannot be undone");
  await page.getByTestId("history-purge-confirm").click();

  await expect(row(page, running)).toHaveCount(0);
  const bin = await listRecycleBin(request);
  expect(bin.map((session) => session.session_id)).not.toContain(running);
  expect(await cardHistory(request, cardId)).toHaveLength(1);
});

test("batch delete and permanent delete work from the recycle bin", async ({
  page,
}) => {
  await openHistory(page);
  await row(page, firstPaused).click();
  await row(page, secondPaused).click({ modifiers: ["Control"] });
  await page.getByTestId("history-delete").click();
  const deleteDialog = page.getByTestId("history-delete-dialog");
  await expect(deleteDialog).toContainText("Move 2 sessions");
  await page.getByTestId("history-delete-confirm").click();
  await expect(row(page, firstPaused)).toHaveCount(0);
  await expect(row(page, secondPaused)).toHaveCount(0);

  await page.getByTestId("history-view-bin").click();
  await expect(row(page, firstPaused)).toBeVisible();
  await expect(row(page, secondPaused)).toBeVisible();
  await row(page, firstPaused).click();
  await row(page, secondPaused).click({ modifiers: ["Control"] });
  await page.getByTestId("history-purge").click();
  const purgeDialog = page.getByTestId("history-purge-dialog");
  await expect(purgeDialog).toContainText("Delete 2 sessions permanently");
  await page.getByTestId("history-purge-confirm").click();
  await expect(row(page, firstPaused)).toHaveCount(0);
  await expect(row(page, secondPaused)).toHaveCount(0);
  await expect(
    page.getByTestId("history-panel").getByText("Recycle bin is empty."),
  ).toBeVisible();
});

test("a long session list scrolls inside the table", async ({ page, request }) => {
  for (let index = 0; index < 15; index += 1) {
    const sessionId = await startSession(request, deckId);
    await endSession(request, sessionId);
  }
  await page.setViewportSize({ width: 1100, height: 500 });
  await openHistory(page);
  await expect(page.locator("tr[data-session-id]").first()).toBeVisible();

  const wrap = page.getByTestId("history-table-wrap");
  await expect(wrap).toBeVisible();
  const metrics = await wrap.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

  await wrap.evaluate((element) => {
    element.scrollTop = 120;
  });
  await expect
    .poll(() => wrap.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  // The header stays sticky above the scrolled rows.
  await expect(
    page.getByRole("columnheader", { name: "Started" }),
  ).toBeVisible();
});

test("ctrl+A selects every deleted session from the bin chrome", async ({
  page,
  request,
}) => {
  await deleteSession(request, firstPaused);
  await deleteSession(request, secondPaused);
  await openHistory(page);
  await page.getByTestId("history-view-bin").click();

  const rows = page.locator("tr[data-session-id]");
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();
  expect(total).toBeGreaterThanOrEqual(2);
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    "No sessions selected",
  );

  // Focus stays on the view toggle; select-all must still reach the rows.
  await page.keyboard.press("Control+A");
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    `${total} selected`,
  );
  await expect(
    page.locator('tr[data-session-id][aria-selected="true"]'),
  ).toHaveCount(total);
  await expect(page.getByTestId("history-view-bin")).toBeFocused();
  await expect(page.getByTestId("history-restore")).toBeEnabled();
});

test("the recycle bin keeps keyboard selection and the row menu", async ({
  page,
  request,
}) => {
  await deleteSession(request, firstPaused);
  await openHistory(page);
  await page.getByTestId("history-view-bin").click();

  await row(page, firstPaused).focus();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByTestId("history-row-menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId("history-menu-restore")).toBeFocused();
  await expect(menu.getByTestId("history-menu-purge")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await row(page, firstPaused).click({ button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId("history-menu-restore")).toBeEnabled();
  await page.keyboard.press("Escape");
});
