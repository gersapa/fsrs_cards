import { expect, test, type APIRequestContext, type Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

async function seedCard(
  request: APIRequestContext,
  front: string,
): Promise<void> {
  const decks = await (await request.get("/v1/decks")).json();
  const created = await request.post("/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: decks[0].deck_id,
      fields: { front, back: "Answer" },
      importance_tier: "c",
    },
  });
  expect(created.status()).toBe(201);
}

test("the Simulation panel forecasts workload and refreshes on demand", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await seedCard(request, "Simulation E2E");
  await openActivityPanel(page, "Simulation", "Simulation");

  const panel = page.getByTestId("simulation-panel");
  await expect(panel.getByTestId("simulation-summary")).toBeVisible({
    timeout: 30_000,
  });
  await expect(panel.getByTestId("simulation-chart")).toBeVisible();

  await panel.getByLabel("Simulation horizon").selectOption("90");
  await expect(
    panel.getByText(/Run again to update the forecast/),
  ).toBeVisible();

  await panel.getByTestId("simulation-run").click();
  await expect(
    panel.getByText(/Run again to update the forecast/),
  ).toBeHidden({ timeout: 30_000 });
});

test("the Simulation panel numeric controls can be cleared and restored", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await seedCard(request, "Numeric controls E2E");
  await openActivityPanel(page, "Simulation", "Simulation");

  const panel = page.getByTestId("simulation-panel");
  await panel.getByLabel("Simulation outcomes").selectOption("profile");

  const seed = panel.getByLabel("Simulation seed");
  await expect(seed).toHaveValue("42");
  await seed.fill("");
  await expect(seed).toHaveValue("");
  await seed.blur();
  await expect(seed).toHaveValue("42");

  const budget = panel.getByLabel("Daily budget minutes");
  await expect(budget).toHaveValue("30");
  await budget.fill("");
  await budget.blur();
  await expect(budget).toHaveValue("30");
});

test("the Simulation panel compares retention against the daily budget", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await seedCard(request, "Retention E2E");
  await openActivityPanel(page, "Simulation", "Simulation");

  const panel = page.getByTestId("simulation-panel");
  await panel.getByTestId("simulation-retention-run").click();

  const table = panel.getByTestId("simulation-retention-table");
  await expect(table).toBeVisible({ timeout: 60_000 });
  await expect(table.locator("tbody tr")).toHaveCount(4);
  await expect(
    panel.getByText(/Budget recommendation|No retention in the grid/),
  ).toBeVisible();
});

test("the command palette opens the Simulation panel", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByPlaceholder("Type a command…").fill("Open Simulation panel");
  await palette.getByPlaceholder("Type a command…").press("Enter");

  await expect(page.getByTestId("simulation-panel")).toBeVisible();
});

test("the Simulation panel survives a reload", async ({ page }) => {
  await page.goto("/");
  await openActivityPanel(page, "Simulation", "Simulation");
  await expect(page.getByTestId("simulation-panel")).toBeVisible();

  await page.reload();
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
});
