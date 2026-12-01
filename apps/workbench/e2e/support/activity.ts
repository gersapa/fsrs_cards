import { expect, type Page } from "@playwright/test";

import { dismissReviewSummary } from "./review";

/**
 * Selects an activity without accidentally collapsing its sidebar when it is
 * already active. Activity icons only manage the sidebar; they never open the
 * activity's middle pane. Exam is the exception: selecting it opens the
 * Simulator window unless an Exam window is already active.
 */
export async function selectActivity(page: Page, label: string): Promise<void> {
  const bar = page.getByTestId("activity-bar");
  const sidebar = page.getByTestId("contextual-sidebar");
  // onReady restores the saved layout after the first render; do not click an
  // icon while that restore can still overwrite the activity state.
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  const button = bar.getByRole("button", { name: label, exact: true });
  const current = await button.getAttribute("aria-current");
  if (current !== "page") {
    await button.click();
  } else if (!(await sidebar.isVisible())) {
    await button.click();
  }
  await expect(sidebar).toBeVisible();
}

/** Clicks the explicit "Open <panel> panel" control in a non-Decks sidebar. */
export async function openPanelFromSidebar(
  page: Page,
  panelTitle: string,
): Promise<void> {
  const button = page
    .getByTestId("contextual-sidebar")
    .getByTestId("activity-open-panel");
  await expect(button).toHaveText(`Open ${panelTitle} panel`);
  await button.click();
}

/** Selects an activity, then opens its companion panel from the sidebar. */
export async function openActivityPanel(
  page: Page,
  activityLabel: string,
  panelTitle: string,
  options: { keepSummary?: boolean } = {},
): Promise<void> {
  await selectActivity(page, activityLabel);
  await openPanelFromSidebar(page, panelTitle);
  if (panelTitle === "Review" && !options.keepSummary) {
    await dismissReviewSummary(page);
  }
}

/** Clicks one of the Exam sidebar's two window buttons. */
export async function openExamWindow(
  page: Page,
  label: "Revision Simulator" | "Revision Scheduler",
): Promise<void> {
  const type =
    label === "Revision Simulator"
      ? "revision-simulator"
      : "revision-scheduler";
  await page.getByTestId(`exam-window-${type}`).click();
}

/** Opens Overview from the Decks sidebar's ⋯ menu without changing its scope. */
export async function openOverviewFromDecksMenu(page: Page): Promise<void> {
  await selectActivity(page, "Decks");
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Deck options", exact: true })
    .click();
  await page.getByTestId("deck-menu-open-overview").click();
}
