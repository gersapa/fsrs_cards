import { expect, test } from "./fixtures/test";
import type { Page } from "./fixtures/test";

import { selectActivity } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  pauseSession,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

let restoreLimits: (() => Promise<void>) | null = null;
let firstPaused = "";
let secondPaused = "";
let running = "";
let deckName = "";

test.beforeEach(async ({ request }) => {
  await endAllSessions(request);
  restoreLimits = await raiseDailyLimits(request);
  const suffix = Date.now();
  deckName = `History lifecycle ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, `History first ${suffix}`);
  await createCard(request, deckId, `History second ${suffix}`);
  firstPaused = await startSession(request, deckId);
  await pauseSession(request, firstPaused);
  secondPaused = await startSession(request, deckId);
  await pauseSession(request, secondPaused);
  running = await startSession(request, deckId);
});

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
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

test("Session history exposes help", async ({ page }) => {
  await openHistory(page);
  await expect(
    page.getByRole("button", { name: "Help for session history" }),
  ).toBeVisible();
});

test("session history selects rows and enables only the applicable actions", async ({
  page,
}) => {
  await openHistory(page);

  // Every row names the set's scope, so a paused set is identifiable before
  // it is resumed.
  await expect(
    page.getByRole("columnheader", { name: "Scope" }),
  ).toBeVisible();
  await expect(row(page, running)).toContainText(`Deck: ${deckName}`);

  await row(page, running).click();
  await expect(row(page, running)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    "1 selected",
  );
  await expect(page.getByTestId("history-resume")).toBeDisabled();
  await expect(page.getByTestId("history-pause")).toBeEnabled();
  await expect(page.getByTestId("history-end")).toBeEnabled();

  await row(page, secondPaused).click({ modifiers: ["Control"] });
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    "2 selected",
  );
  await expect(page.getByTestId("history-resume")).toBeDisabled();

  await row(page, running).click();
  await row(page, firstPaused).click({ modifiers: ["Shift"] });
  await expect(row(page, secondPaused)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    "3 selected",
  );

  await page.keyboard.press("Control+A");
  await expect(page.getByTestId("history-selection-count")).not.toHaveText(
    "No sessions selected",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    "No sessions selected",
  );
});

test("ctrl+A selects every session from the panel chrome", async ({ page }) => {
  await openHistory(page);

  const rows = page.locator("tr[data-session-id]");
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();
  expect(total).toBeGreaterThan(0);
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    "No sessions selected",
  );

  // The bug case: focus is not inside the table at all.
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Control+A");
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    `${total} selected`,
  );
  await expect(
    page.locator('tr[data-session-id][aria-selected="true"]'),
  ).toHaveCount(total);

  // A focused header/toolbar button still selects, and keeps focus.
  const refresh = page.getByRole("button", { name: "Refresh" });
  await refresh.focus();
  await page.keyboard.press("Control+A");
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    `${total} selected`,
  );
  await expect(refresh).toBeFocused();

  await rows.first().focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    "No sessions selected",
  );
});

test("session history navigates and extends the selection with the keyboard", async ({
  page,
}) => {
  await openHistory(page);

  await row(page, running).focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, secondPaused)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.keyboard.press("Shift+ArrowDown");
  await expect(row(page, firstPaused)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("history-selection-count")).toHaveText(
    "2 selected",
  );

  await page.keyboard.press("Space");
  await expect(row(page, firstPaused)).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("Home");
  await expect(row(page, running)).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("Control+ArrowDown");
  await expect(row(page, running)).toHaveAttribute("aria-selected", "true");
  await expect(row(page, secondPaused)).toHaveAttribute(
    "aria-selected",
    "false",
  );
});

test("pause and resume from session history stay in sync with Review", async ({
  page,
}) => {
  await openHistory(page);

  await row(page, running).click();
  await page.getByTestId("history-pause").click();
  await expect(row(page, running).locator('[data-status="paused"]')).toBeVisible();
  await expect(row(page, running)).toHaveAttribute("aria-selected", "true");

  await row(page, secondPaused).click();
  await page.getByTestId("history-resume").click();
  // The shell focuses Review when a set starts or resumes.
  await expect(page.getByTestId("review-panel")).toBeVisible();
  await expect(
    page.getByTestId("review-panel").getByRole("button", { name: "Pause" }),
  ).toBeVisible();

  await openHistory(page);
  await expect(row(page, secondPaused).locator('[data-status="active"]')).toBeVisible();
  await expect(row(page, running).locator('[data-status="paused"]')).toBeVisible();

  await row(page, firstPaused).click();
  await row(page, running).click({ modifiers: ["Control"] });
  await expect(page.getByTestId("history-resume")).toBeDisabled();
});

test("end cancels, confirms, and keeps the rows in history", async ({ page }) => {
  await openHistory(page);

  await row(page, running).click();
  await page.getByTestId("history-end").click();
  const dialog = page.getByTestId("history-end-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("End this session?");
  await page.getByTestId("history-end-cancel").click();
  await expect(dialog).toBeHidden();
  await expect(row(page, running).locator('[data-status="active"]')).toBeVisible();

  await row(page, running).click();
  await row(page, secondPaused).click({ modifiers: ["Control"] });
  await page.getByTestId("history-end").click();
  await expect(dialog).toContainText("End 2 sessions?");
  await page.getByTestId("history-end-confirm").click();
  await expect(dialog).toBeHidden();
  await expect(row(page, running).locator('[data-status="ended"]')).toBeVisible();
  await expect(
    row(page, secondPaused).locator('[data-status="ended"]'),
  ).toBeVisible();
  await expect(row(page, running)).toBeVisible();

  await row(page, running).click();
  await expect(page.getByTestId("history-resume")).toBeDisabled();
  await expect(page.getByTestId("history-pause")).toBeDisabled();
  await expect(page.getByTestId("history-end")).toBeDisabled();
});

test("the row menu opens from the pointer and the keyboard", async ({ page }) => {
  await openHistory(page);

  await row(page, running).click({ button: "right" });
  const menu = page.getByTestId("history-row-menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId("history-menu-pause")).toBeEnabled();
  await expect(menu.getByTestId("history-menu-resume")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(row(page, running)).toBeFocused();

  await row(page, secondPaused).focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId("history-menu-resume")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByTestId("history-menu-end")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(row(page, secondPaused)).toBeFocused();
});
