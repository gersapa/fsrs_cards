import { expect, test } from "./fixtures/test";

import { openActivityPanel, selectActivity } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

const FLOWCHART = [
  "```mermaid",
  "flowchart TD",
  '  A["Glycine + Succinyl-CoA"] -->|ALA synthase| B["δ-Aminolevulinic acid (ALA)"]',
  "  style A fill:#ffcdd2,stroke:#c62828,color:#8b0000",
  "```",
].join("\n");

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
});

test("renders a mermaid fence in the note editor preview", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("textbox", { name: /front/i }).fill(FLOWCHART);

  const diagram = notes.locator(
    '[data-mermaid-diagram][data-mermaid-state="ready"] svg',
  );
  await expect(diagram).toBeVisible();
  await expect(diagram).toContainText("Glycine + Succinyl-");
  await expect(diagram).toContainText("ALA synthase");
});

test("renders a mermaid fence in the document preview and falls back for invalid source", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Mermaid document ${Date.now()}`,
      body: `${FLOWCHART}\n\n\`\`\`mermaid\nnot a diagram\n\`\`\`\n\nTrailing paragraph\n`,
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };

  await page.goto("/");
  await selectActivity(page, "Documents");
  await page.getByTestId(`document-item-${document.document_id}`).click();
  const preview = page.getByTestId("document-preview");
  await expect(preview).toBeVisible();

  const diagram = preview.locator(
    '[data-mermaid-diagram][data-mermaid-state="ready"] svg',
  );
  await expect(diagram).toBeVisible();
  await expect(diagram).toContainText("Glycine + Succinyl-");

  const fallback = preview.locator(
    '[data-mermaid-diagram][data-mermaid-state="error"]',
  );
  await expect(fallback).toContainText("not a diagram");
  await expect(fallback.locator("[data-mermaid-error]")).toBeVisible();
  await expect(preview).toContainText("Trailing paragraph");
});

test("renders a mermaid fence in Review and repetitions", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Mermaid deck ${stamp}`);
  await createCard(request, deckId, FLOWCHART, "Answer after diagram");
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");

  const diagram = review.locator(
    '[data-mermaid-diagram][data-mermaid-state="ready"] svg',
  );
  await expect(diagram).toBeVisible();
  await expect(diagram).toContainText("Glycine + Succinyl-");
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Answer after diagram")).toBeVisible();
});
