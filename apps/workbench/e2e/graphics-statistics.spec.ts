import { expect, test } from "./fixtures/test";

import { openActivityPanel, selectActivity } from "./support/activity";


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

const TABS = [
  { id: "calendar", title: "Calendar", graphs: ["calendar"] },
  { id: "workload", title: "Workload", graphs: ["today", "added", "future-due"] },
  { id: "collection", title: "Collection", graphs: ["card-counts", "reviews"] },
  { id: "retention", title: "Retention", graphs: ["retention", "review-intervals"] },
  {
    id: "memory",
    title: "Card Memory",
    graphs: ["card-stability", "card-difficulty", "card-retrievability"],
  },
  {
    id: "habits",
    title: "Review Habits",
    graphs: ["hourly-breakdown", "answer-buttons"],
  },
] as const;

async function seedReviewedCard(request: import("@playwright/test").APIRequestContext) {
  await endActiveSession(request);
  const decks = await (await request.get(`/v1/decks`)).json();
  const deck = decks[0];
  // Earlier specs can consume the shared profile's daily allowance.
  const presets = (await (
    await request.get(`/v1/presets`)
  ).json()) as Array<{ preset_id: string; version: number }>;
  const preset = presets.find((candidate) => candidate.preset_id === deck.preset_id);
  if (preset) {
    await request.patch(`/v1/presets/${preset.preset_id}`, {
      data: {
        version: preset.version,
        new_per_day: 1000,
        reviews_per_day: 1000,
      },
    });
  }
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front: "Statistics seed question", back: "Seed answer" },
      tags: ["stats-seed"],
      importance_tier: "c",
    },
  });
  expect(created.ok()).toBeTruthy();
  const note = await created.json();
  const started = await request.post(`/v1/sessions`, {
    data: { settings: { randomization_mode: "off" }, seed: 11 },
  });
  expect(started.ok()).toBeTruthy();
  const session = await started.json();
  const reviewed = await request.post(`/v1/reviews`, {
    data: {
      session_id: session.session.session_id,
      card_id: note.cards[0].card_id,
      rating: 3,
    },
  });
  expect(reviewed.ok()).toBeTruthy();
}

test("graphics statistics groups graphs into six tabs and remembers order", async ({
  page,
  request,
}) => {
  await seedReviewedCard(request);
  await page.goto("/");
  await openActivityPanel(page, "Graphics statistics", "Graphics Statistics");

  const panel = page.getByTestId("graphics-statistics-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("tab")).toHaveCount(TABS.length);
  await expect(panel.getByTestId("statistics-tab-calendar")).toHaveAttribute(
    "aria-selected",
    "true",
  );

  for (const tab of TABS) {
    await panel.getByTestId(`statistics-tab-${tab.id}`).click();
    await expect(panel.getByTestId(`statistics-tab-${tab.id}`)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(panel.getByTestId(`statistics-tabpanel-${tab.id}`)).toBeVisible();
    for (const graphId of tab.graphs) {
      await expect(panel.getByTestId(`graph-${graphId}`)).toBeVisible();
    }
  }

  // The file-level controls stay shared across tabs.
  await panel.getByTestId("statistics-tab-workload").click();
  await expect(panel.getByTestId("graph-future-due")).toBeVisible();
  await panel.getByRole("radio", { name: "all history" }).check();
  await panel
    .getByTestId("graph-future-due")
    .getByRole("radio", { name: "1 year" })
    .check();

  // Each graph is movable inside its tab; Alt+Right and Alt+Left reorder it.
  const todayGrip = panel.getByRole("button", { name: "Move Today" });
  await todayGrip.focus();
  await page.keyboard.press("Alt+ArrowRight");
  await page.keyboard.press("Alt+ArrowRight");
  const todaySlot = panel.getByTestId("graph-slot-today");
  await expect(todaySlot).toHaveCSS("order", "2");
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(todaySlot).toHaveCSS("order", "1");

  // The same reorder works by dragging the grip onto another graph. HTML5
  // drag can miss under parallel CPU load; retry it before failing.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await panel
        .getByRole("button", { name: "Move Today" })
        .dragTo(panel.getByTestId("graph-added"));
      await expect(todaySlot).toHaveCSS("order", "0", { timeout: 2_000 });
      break;
    } catch (error) {
      if (attempt === 2) {
        throw error;
      }
    }
  }

  await page.screenshot({
    path: test.info().outputPath("graphics-statistics-tabs.png"),
  });

  // Settings controls the graph list; empty tabs say so instead of breaking.
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  const settings = page.getByTestId("settings-panel");
  await settings.getByRole("checkbox", { name: "Calendar" }).uncheck();
  await openActivityPanel(page, "Graphics statistics", "Graphics Statistics");
  await panel.getByTestId("statistics-tab-calendar").click();
  await expect(panel.getByTestId("graph-calendar")).toHaveCount(0);
  await expect(panel.getByText("No graphs are visible on this tab")).toBeVisible();

  // The active tab, visibility, and per-tab order all survive a reload.
  await page.reload();
  const reloaded = page.getByTestId("graphics-statistics-panel");
  await expect(reloaded.getByTestId("statistics-tab-calendar")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(reloaded.getByTestId("graph-calendar")).toHaveCount(0);
  await reloaded.getByTestId("statistics-tab-workload").click();
  await expect(reloaded.getByTestId("graph-slot-today")).toHaveCSS("order", "0");

  // Restore every graph so the suite leaves no surprising preference behind.
  await selectActivity(page, "Graphics statistics");
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  await page
    .getByTestId("settings-panel")
    .getByRole("button", { name: "Show all graphs" })
    .click();
  await openActivityPanel(page, "Graphics statistics", "Graphics Statistics");
  await reloaded.getByTestId("statistics-tab-calendar").click();
  await expect(reloaded.getByTestId("graph-calendar")).toBeVisible();
});

test("statistics search narrows the report and clears cleanly", async ({
  page,
  request,
}) => {
  await seedReviewedCard(request);
  await page.goto("/");
  await openActivityPanel(page, "Graphics statistics", "Graphics Statistics");
  const panel = page.getByTestId("graphics-statistics-panel");
  await panel.getByTestId("statistics-tab-collection").click();
  await expect(panel.getByTestId("graph-card-counts")).toBeVisible();

  await panel
    .getByRole("textbox", { name: "Search cards in statistics" })
    .fill("no such card");
  await panel.getByRole("button", { name: "Search", exact: true }).click();
  await expect(panel.getByText("Searching for")).toBeVisible();
  await panel.getByTestId("statistics-tab-workload").click();
  await expect(panel.getByTestId("graph-added")).toContainText("NO DATA");

  await panel.getByRole("button", { name: "Clear" }).click();
  await expect(panel.getByRole("button", { name: "Clear" })).toHaveCount(0);
});
