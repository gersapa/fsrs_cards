import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
  openPanelFromSidebar,
  selectActivity,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";
import { raiseDailyLimits } from "./support/sessions";
import { setBrowserEditorOpen } from "./support/settings";


// The Browser editor open flag is a shared account setting; a previous spec may
// have left the pane open, which hides the Browse selection bar.
test.beforeEach(async ({ request }) => {
  await setBrowserEditorOpen(request, false);
});

// Specs share one temporary library and session state; a previous spec can
// leave an active set behind, which makes Study Now refuse silently.
async function endActiveSession(
  request: import("@playwright/test").APIRequestContext,
) {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string; status: string };
  } | null;
  if (active?.session?.status === "active") {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

test("the workbench shell loads and reaches the API", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/");
  const activityBar = page.getByTestId("activity-bar");
  await expect(activityBar).toBeVisible();
  await expect(page.getByText("FSRS Cards", { exact: false }).first()).toBeVisible();
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
  await expect(page.getByText("API connected")).toBeVisible();
  await expect(page.getByTestId("contextual-sidebar")).toBeVisible();
  await expect(
    activityBar.getByRole("button", { name: "Home", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    activityBar.getByRole("button", { name: "Home", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
});

test("every activity icon switches only the sidebar", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByTestId("activity-bar");
  const sidebar = page.getByTestId("contextual-sidebar");
  const welcome = page.getByTestId("welcome-panel");
  const activities = [
    ["Browse", "browse"],
    ["Decks", "decks"],
    ["Review", "review"],
    ["Statistics", "statistics"],
    ["Graphics statistics", "graphics"],
    ["Note types", "noteTypes"],
  ] as const;

  await expect(sidebar).toBeVisible();
  await expect(welcome).toBeVisible();
  for (const [label, id] of activities) {
    const button = bar.getByRole("button", { name: label, exact: true });
    await button.click();
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveAttribute("data-activity", id);
    await expect(button).toHaveAttribute("aria-current", "page");
    await expect(welcome).toBeVisible();

    await button.click();
    await expect(sidebar).toBeHidden();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(welcome).toBeVisible();

    await button.click();
    await expect(sidebar).toBeVisible();
    await expect(welcome).toBeVisible();
  }
});

test("a collapsed sidebar and its selected activity survive reload", async ({
  page,
}) => {
  await page.goto("/");
  const bar = page.getByTestId("activity-bar");
  const sidebar = page.getByTestId("contextual-sidebar");
  const statistics = bar.getByRole("button", {
    name: "Statistics",
    exact: true,
  });

  await statistics.click();
  await expect(sidebar).toBeVisible();
  await statistics.click();
  await expect(sidebar).toBeHidden();

  await page.reload();
  await expect(sidebar).toBeHidden();
  await expect(statistics).toHaveAttribute("aria-current", "page");
  await expect(statistics).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("welcome-panel")).toBeVisible();

  await statistics.click();
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toHaveAttribute("data-activity", "statistics");
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
});

test("the Decks Overview opener keeps the current scope", async ({ page }) => {
  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  const summary = page.getByTestId("overview-summary");
  await expect(summary.getByRole("heading", { name: "All Decks" })).toBeVisible();

  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Default", exact: true })
    .click();
  await expect(summary.getByRole("heading", { name: "Default" })).toBeVisible();

  // Switching activities and collapsing/expanding leaves the Overview scope.
  await selectActivity(page, "Browse");
  await expect(overview).toBeVisible();
  await expect(summary.getByRole("heading", { name: "Default" })).toBeVisible();
  await selectActivity(page, "Decks");
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Deck options", exact: true })
    .click();
  await page.getByTestId("deck-menu-open-overview").click();
  await expect(summary.getByRole("heading", { name: "Default" })).toBeVisible();

  // All decks is still the explicit reset.
  await page.getByTestId("decks-action-all").click();
  await expect(summary.getByRole("heading", { name: "All Decks" })).toBeVisible();
});

test("the deck context menu opens a deck summary", async ({ page }) => {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks", exact: true })
    .click();
  const row = page
    .getByTestId("contextual-sidebar")
    .locator('[data-deck-name="Default"]')
    .first();
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open deck summary" }).click();
  const summary = page.getByTestId("deck-summary-panel");
  await expect(summary).toBeVisible();

  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open deck summary" }).click();
  await expect(summary).toHaveCount(1);
});

test("the review stream opens without a Start a session button", async ({
  page,
}) => {
  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByTestId("review-scope")).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Start a session" }),
  ).toHaveCount(0);
});

