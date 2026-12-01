import { expect, test } from "./fixtures/test";

import { openExamWindow, selectActivity } from "./support/activity";

test("Exam lists both windows and opens the Simulator by default", async ({
  page,
}) => {
  await page.goto("/");
  await selectActivity(page, "Exam");

  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(sidebar.getByRole("heading", { name: "Exam" })).toBeVisible();
  await expect(
    sidebar.getByTestId("exam-window-revision-simulator"),
  ).toBeVisible();
  await expect(
    sidebar.getByTestId("exam-window-revision-scheduler"),
  ).toBeVisible();

  await expect(page.getByTestId("revision-simulator-panel")).toBeVisible();
  await expect(page.getByTestId("revision-scheduler-panel")).toHaveCount(0);

  await openExamWindow(page, "Revision Scheduler");
  const scheduler = page.getByTestId("revision-scheduler-panel");
  await expect(scheduler).toBeVisible();
  await expect(
    scheduler.getByRole("heading", { name: "Revision Scheduler" }),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("revision-scheduler-panel")).toBeVisible();
});

test("a version 11 layout migrates to the Exam activity", async ({ page }) => {
  await page.addInitScript(() => {
    const layout = {
      version: 11,
      panels: [
        {
          id: "revision-simulator-1",
          type: "revision-simulator",
          title: "Revision simulator",
          config: { kind: "revision-simulator" },
        },
      ],
      activePanelId: "revision-simulator-1",
      dockview: null,
      shell: {
        activity: "revisionSimulator",
        sidebarOpen: true,
        sidebarWidth: 310,
        secondarySidebarOpen: false,
        secondarySidebarWidth: 280,
        deckColumns: { new: true, learn: true, due: true },
      },
    };
    window.localStorage.setItem(
      "fsrs-cards.workspace.layout.v1",
      JSON.stringify(layout),
    );
  });

  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();

  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(sidebar.getByRole("heading", { name: "Exam" })).toBeVisible();
  await expect(page.getByTestId("revision-simulator-panel")).toBeVisible();
});
