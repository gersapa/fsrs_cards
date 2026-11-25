import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "./fixtures/test";

import { openOverviewFromDecksMenu } from "./support/activity";
import { dismissReviewSummary } from "./support/review";

async function endActiveSession(request: APIRequestContext): Promise<void> {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string };
  } | null;
  if (active) {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

async function createDeck(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    preset_id: string;
  }>;
  const created = await request.post("/v1/decks", {
    data: { name, preset_id: decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

async function createNote(
  request: APIRequestContext,
  deckId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const created = await request.post("/v1/notes", {
    data: { deck_id: deckId, ...data },
  });
  expect(created.ok()).toBeTruthy();
}

async function cloneBasicWithBackTemplate(
  request: APIRequestContext,
  label: string,
  answer: string,
): Promise<string> {
  const name = `${label} ${Date.now()}`;
  const cloned = await request.post("/v1/note-types", {
    data: { name, clone_from: "basic" },
  });
  expect(cloned.ok()).toBeTruthy();
  const type = (await cloned.json()) as {
    note_type_id: string;
    key: string;
    templates: Array<{ key: string; name: string }>;
  };
  const saved = await request.put(
    `/v1/note-types/${type.note_type_id}/templates`,
    {
      data: {
        templates: [
          {
            name: type.templates[0]!.name,
            original_key: type.templates[0]!.key,
            question: "{{front}}",
            answer,
          },
        ],
      },
    },
  );
  expect(saved.ok()).toBeTruthy();
  return type.key;
}

async function openDeckReview(page: Page, deckName: string): Promise<void> {
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: deckName, exact: true })
    .click();
  await overview.getByRole("button", { name: "Study Now" }).click();
  await dismissReviewSummary(page);
}

test("the review back shows only what the back template renders", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Back face ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const noteType = await cloneBasicWithBackTemplate(
    request,
    "Plain back type",
    "{{back}}",
  );
  const front = `Only on the front ${suffix}`;
  await createNote(request, deckId, {
    note_type: noteType,
    fields: { front, back: `Only on the back ${suffix}` },
  });

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText(`Only on the back ${suffix}`)).toBeVisible();
  await expect(review.getByText(front)).toHaveCount(0);
});

test("the back repeats the front only when the template uses FrontSide", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `FrontSide ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const noteType = await cloneBasicWithBackTemplate(
    request,
    "FrontSide type",
    "{{FrontSide}}<br>{{back}}",
  );
  const front = `Repeated front ${suffix}`;
  await createNote(request, deckId, {
    note_type: noteType,
    fields: { front, back: `Repeated back ${suffix}` },
  });

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  const frontStyle = await review
    .getByText(front)
    .first()
    .evaluate((element) => ({
      size: getComputedStyle(element).fontSize,
      align: getComputedStyle(element).textAlign,
    }));
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByText(`Repeated back ${suffix}`)).toBeVisible();
  const backStyle = await review
    .getByText(`Repeated back ${suffix}`)
    .first()
    .evaluate((element) => ({
      size: getComputedStyle(element).fontSize,
      align: getComputedStyle(element).textAlign,
    }));
  expect(backStyle).toEqual(frontStyle);
  expect(backStyle.align).toBe("left");
});

test("the cloze back reveals the text once without repeating the question", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Cloze back ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createNote(request, deckId, {
    note_type: "cloze",
    fields: {
      text: `The {{c1::mitochondria}} makes ATP ${suffix}`,
    },
  });

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(/\[\.\.\.\]/)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(
    review.getByText(`The mitochondria makes ATP ${suffix}`),
  ).toBeVisible();
  await expect(review.getByText(/\[\.\.\.\]/)).toHaveCount(0);
});

test("a typed-answer card follows its back template with no exception", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Typed deck ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const front = `Typed front ${suffix}`;
  await createNote(request, deckId, {
    note_type: "basic_type_in_answer",
    fields: { front, back: `Typed answer ${suffix}` },
  });

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await review.getByLabel("Type the answer").fill("typed answer");
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText(`Typed answer ${suffix}`)).toBeVisible();
  // Its stock back template includes {{FrontSide}}, so the question stays.
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByText(/Your answer:/)).toBeVisible();
});

test("a multiple-choice back keeps one template-driven front copy", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `MC back ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const front = `MC front ${suffix}`;
  await createNote(request, deckId, {
    note_type: "multiple_choice",
    fields: {
      front,
      choice_1: "Alpha",
      choice_2: "Beta",
      correct: "a",
    },
  });

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("radio", { name: /Alpha/ }).check();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText(front)).toHaveCount(1);
  await expect(review.getByText(/Correct answer/)).toBeVisible();
});
