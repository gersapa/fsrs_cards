import type { Locator } from "@playwright/test";

import { expect, test, type Page } from "./fixtures/test";
import type { APIRequestContext } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

async function openReview(
  page: Page,
  request: APIRequestContext,
): Promise<{
  review: Locator;
  front: string;
}> {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Presentation deck ${stamp}`);
  const front = `Presentation card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  // The layout save is debounced; let it settle before the baseline.
  await page.waitForTimeout(300);
  return { review, front };
}

async function layoutSnapshot(page: Page): Promise<string | null> {
  return page.evaluate(() =>
    window.localStorage.getItem("fsrs-cards.workspace.layout.v1"),
  );
}

interface EscapeFrame {
  presented: boolean;
  scrim: boolean;
}

/**
 * Sample every animation frame while an action swaps panels, so a dropped
 * presentation surface between Review and the Overview summary is visible as
 * a frame with no presented panel (or no Theater scrim).
 */
async function recordEscapeFrames(
  page: Page,
  action: () => Promise<void>,
): Promise<EscapeFrame[]> {
  await page.evaluate(() => {
    const state = window as unknown as {
      __escapeFrames: EscapeFrame[];
      __escapeRecording: boolean;
    };
    state.__escapeFrames = [];
    state.__escapeRecording = true;
    const sample = () => {
      if (!state.__escapeRecording) {
        return;
      }
      const presented = Array.from(
        document.querySelectorAll("[data-presentation]"),
      ).some((element) => {
        const mode = element.getAttribute("data-presentation");
        if (mode !== "focus" && mode !== "theater") {
          return false;
        }
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
      state.__escapeFrames.push({
        presented,
        scrim:
          document.querySelectorAll('[data-testid="review-theater-scrim"]')
            .length > 0,
      });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await action();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  return page.evaluate(() => {
    const state = window as unknown as {
      __escapeFrames: EscapeFrame[];
      __escapeRecording: boolean;
    };
    state.__escapeRecording = false;
    return state.__escapeFrames;
  });
}

async function delayOverviewModule(page: Page): Promise<void> {
  await page.route(/OverviewPanel/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue();
  });
}

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
});

test("the card follows the presentation modes", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(
    review
      .getByRole("button", { name: "Show answer" })
      .or(review.getByTestId("review-empty")),
  ).toBeVisible();
  await review.focus();
  const viewport = page.viewportSize()!;
  const dockBox = await review.boundingBox();
  expect(dockBox).not.toBeNull();
  await page.waitForTimeout(300);
  const layoutBefore = await layoutSnapshot(page);

  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  const theater = page.getByTestId("review-theater-window");
  await expect(theater).toBeVisible();
  const theaterBox = await theater.boundingBox();
  expect(theaterBox).not.toBeNull();
  expect(theaterBox!.width).toBeCloseTo(viewport.width * 0.6, -1);
  expect(theaterBox!.height).toBeCloseTo(viewport.height * 0.8, -1);
  expect(theaterBox!.x).toBeCloseTo(
    (viewport.width - theaterBox!.width) / 2,
    -1,
  );
  expect(theaterBox!.y).toBeCloseTo(
    (viewport.height - theaterBox!.height) / 2,
    -1,
  );
  await expect(page.getByTestId("review-theater-scrim")).toBeVisible();
  expect(
    await page.evaluate(() => {
      const element = document.querySelector(
        '[data-testid="review-theater-scrim"]',
      );
      return element ? getComputedStyle(element).backgroundColor : null;
    }),
  ).toBe("rgba(0, 0, 0, 0.7)");

  const grip = theater.locator('[title="Drag to move"]');
  const gripBox = await grip.boundingBox();
  expect(gripBox).not.toBeNull();
  await page.mouse.move(gripBox!.x + 20, gripBox!.y + 8);
  await page.mouse.down();
  await page.mouse.move(gripBox!.x + 70, gripBox!.y + 48, { steps: 5 });
  await page.mouse.up();
  const moved = await theater.boundingBox();
  expect(moved).not.toBeNull();
  expect(moved!.x).toBeGreaterThan(theaterBox!.x + 10);

  const resizer = theater.locator('[title="Drag to resize"]');
  const resizerBox = await resizer.boundingBox();
  expect(resizerBox).not.toBeNull();
  await page.mouse.move(resizerBox!.x + 8, resizerBox!.y + 8);
  await page.mouse.down();
  await page.mouse.move(resizerBox!.x - 60, resizerBox!.y - 60, { steps: 5 });
  await page.mouse.up();
  const resized = await theater.boundingBox();
  expect(resized).not.toBeNull();
  expect(resized!.width).toBeLessThan(moved!.width - 20);

  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
  await expect(theater).toHaveCount(0);

  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  const focusBox = await review.boundingBox();
  expect(focusBox).not.toBeNull();
  expect(focusBox!.width).toBeCloseTo(viewport.width, 0);
  expect(focusBox!.height).toBeCloseTo(viewport.height, 0);

  // Toggling the mode again returns Review to its docked pane.
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
  const restored = await review.boundingBox();
  expect(restored).not.toBeNull();
  expect(restored!.width).toBeCloseTo(dockBox!.width, 0);

  // The command palette targets the active Review pane.
  await page.keyboard.press("Control+k");
  const paletteInput = page.getByPlaceholder("Type a command…");
  await paletteInput.fill("Review: Theater mode");
  await page.keyboard.press("Enter");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  await expect(page.getByTestId("review-theater-window")).toBeVisible();

  await page.keyboard.press("Control+k");
  await paletteInput.fill("Review: Exit focus/theater");
  await page.keyboard.press("Enter");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
  await expect(page.getByTestId("review-theater-window")).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await layoutSnapshot(page)).toBe(layoutBefore);
});

test("clicking outside the Theater window exits Theater", async ({
  page,
  request,
}) => {
  const { review } = await openReview(page, request);
  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  const theater = page.getByTestId("review-theater-window");
  await expect(theater).toBeVisible();

  // A press inside the frame keeps Theater open.
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(theater).toBeVisible();

  // A primary-button press on the scrim outside the frame exits Theater.
  await page.mouse.click(5, 5);
  await expect(theater).toHaveCount(0);
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
});

test("Focus fills the window and Theater opens a floating review window", async ({
  page,
  request,
}) => {
  const { review } = await openReview(page, request);
  await review.focus();

  const initialBox = await review.boundingBox();
  expect(initialBox).not.toBeNull();
  const initialLayout = await layoutSnapshot(page);

  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  const viewport = page.viewportSize();
  const focusBox = await review.boundingBox();
  expect(focusBox).not.toBeNull();
  expect(focusBox!.x).toBeCloseTo(0, 0);
  expect(focusBox!.y).toBeCloseTo(0, 0);
  expect(focusBox!.width).toBeCloseTo(viewport!.width, 0);
  expect(focusBox!.height).toBeCloseTo(viewport!.height, 0);
  // The fixed Review surface covers the shell header, not just its own pane.
  expect(
    await page.evaluate(
      () =>
        document
          .elementFromPoint(8, 8)
          ?.closest('[data-testid="review-panel"]') !== null,
    ),
  ).toBe(true);

  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
  const restoredBox = await review.boundingBox();
  expect(restoredBox).not.toBeNull();
  expect(restoredBox!.x).toBeCloseTo(initialBox!.x, 0);
  expect(restoredBox!.y).toBeCloseTo(initialBox!.y, 0);
  expect(restoredBox!.width).toBeCloseTo(initialBox!.width, 0);
  expect(restoredBox!.height).toBeCloseTo(initialBox!.height, 0);

  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  const theaterWindow = page.getByTestId("review-theater-window");
  await expect(theaterWindow).toBeVisible();
  const theaterBox = await theaterWindow.boundingBox();
  const viewportWidth = viewport!.width;
  const viewportHeight = viewport!.height;
  expect(theaterBox).not.toBeNull();
  // Default: 60% of the screen wide, 80% tall, centered.
  expect(theaterBox!.width).toBeCloseTo(viewportWidth * 0.6, -1);
  expect(theaterBox!.height).toBeCloseTo(viewportHeight * 0.8, -1);
  expect(theaterBox!.x).toBeCloseTo(
    (viewportWidth - theaterBox!.width) / 2,
    -1,
  );
  expect(theaterBox!.y).toBeCloseTo(
    (viewportHeight - theaterBox!.height) / 2,
    -1,
  );

  const scrim = page.getByTestId("review-theater-scrim");
  await expect(scrim).toBeVisible();
  expect(
    await page.evaluate(() => {
      const element = document.querySelector(
        '[data-testid="review-theater-scrim"]',
      );
      return element ? getComputedStyle(element).backgroundColor : null;
    }),
  ).toBe("rgba(0, 0, 0, 0.7)");
  expect(
    await page.evaluate(
      () =>
        document.elementFromPoint(5, 5)?.getAttribute("data-testid") ??
        null,
    ),
  ).toBe("review-theater-scrim");

  // The borderless grip moves the window.
  const grip = theaterWindow.locator('[title="Drag to move"]');
  const gripBox = await grip.boundingBox();
  expect(gripBox).not.toBeNull();
  await page.mouse.move(gripBox!.x + 20, gripBox!.y + 8);
  await page.mouse.down();
  await page.mouse.move(gripBox!.x + 70, gripBox!.y + 48, { steps: 5 });
  await page.mouse.up();
  const movedBox = await theaterWindow.boundingBox();
  expect(movedBox).not.toBeNull();
  expect(movedBox!.x).toBeGreaterThan(theaterBox!.x + 10);
  expect(movedBox!.y).toBeGreaterThan(theaterBox!.y + 10);

  // The corner handle resizes it.
  const resizer = theaterWindow.locator('[title="Drag to resize"]');
  const resizerBox = await resizer.boundingBox();
  expect(resizerBox).not.toBeNull();
  await page.mouse.move(resizerBox!.x + 8, resizerBox!.y + 8);
  await page.mouse.down();
  await page.mouse.move(resizerBox!.x - 60, resizerBox!.y - 60, { steps: 5 });
  await page.mouse.up();
  const resizedBox = await theaterWindow.boundingBox();
  expect(resizedBox).not.toBeNull();
  expect(resizedBox!.width).toBeLessThan(movedBox!.width - 20);
  expect(resizedBox!.height).toBeLessThan(movedBox!.height - 20);

  // The Review surface stays interactive inside the floating window.
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();

  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
  await expect(theaterWindow).toHaveCount(0);
  await expect(scrim).toHaveCount(0);
  const restoredDockBox = await review.boundingBox();
  expect(restoredDockBox).not.toBeNull();
  expect(restoredDockBox!.width).toBeCloseTo(initialBox!.width, 0);
  expect(restoredDockBox!.height).toBeCloseTo(initialBox!.height, 0);
  await page.waitForTimeout(300);
  expect(await layoutSnapshot(page)).toBe(initialLayout);
});

test("Escape pauses on the Overview inside Focus and resumes in Focus", async ({
  page,
  request,
}) => {
  const { review, front } = await openReview(page, request);
  await review.focus();
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();

  // Answer side -> question side, still in Focus.
  await page.keyboard.press("Escape");
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await expect(review).toHaveAttribute("data-review-presentation", "focus");

  // Question side -> the Overview summary takes over the same Focus surface.
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await expect(overview).toHaveAttribute("data-presentation", "focus");
  const viewport = page.viewportSize()!;
  const focusBox = await overview.boundingBox();
  expect(focusBox).not.toBeNull();
  expect(focusBox!.width).toBeCloseTo(viewport.width, 0);
  expect(focusBox!.height).toBeCloseTo(viewport.height, 0);

  // Open review returns to the pending card without dropping Focus.
  await overview.getByRole("button", { name: "Open review" }).click();
  const resumed = page.getByTestId("review-panel");
  await expect(resumed).toHaveAttribute("data-review-presentation", "focus");
  await expect(resumed.getByText(front)).toBeVisible();

  // Escape on the summary itself leaves the mode and keeps the Overview pane.
  await resumed.focus();
  await page.keyboard.press("Escape");
  await expect(overview).toHaveAttribute("data-presentation", "focus");
  await page.keyboard.press("Escape");
  await expect(overview).toHaveAttribute("data-presentation", "normal");
  await expect(overview).toBeVisible();
});

test("Escape pauses on the Overview inside Theater and Study Now resumes Theater", async ({
  page,
  request,
}) => {
  const { review, front } = await openReview(page, request);
  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");

  // Escape opens the Overview summary inside the Theater window.
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await expect(overview).toHaveAttribute("data-presentation", "theater");
  const summaryWindow = page.getByTestId("overview-theater-window");
  await expect(summaryWindow).toBeVisible();
  await expect(summaryWindow.getByTestId("overview-panel")).toBeVisible();
  await expect(page.getByTestId("review-theater-window")).toHaveCount(0);
  await expect(page.getByTestId("review-theater-scrim")).toBeVisible();

  // Space starts Study Now and hands Theater back to Review.
  await expect(
    overview.getByRole("button", { name: "Study Now", exact: true }).first(),
  ).toBeVisible();
  await overview.focus();
  await page.keyboard.press(" ");
  const resumed = page.getByTestId("review-panel");
  await expect(resumed).toHaveAttribute("data-review-presentation", "theater");
  await expect(page.getByTestId("review-theater-window")).toBeVisible();
  await expect(resumed.getByText(front)).toBeVisible();

  // Escape on the summary closes Theater and leaves the normal Overview pane.
  await resumed.focus();
  await page.keyboard.press("Escape");
  await expect(overview).toHaveAttribute("data-presentation", "theater");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("overview-theater-window")).toHaveCount(0);
  await expect(page.getByTestId("review-theater-scrim")).toHaveCount(0);
  await expect(overview).toHaveAttribute("data-presentation", "normal");
  await expect(overview).toBeVisible();
});

test("Ctrl+L resumes from a Theater summary in Theater", async ({
  page,
  request,
}) => {
  const { review, front } = await openReview(page, request);
  await review.focus();
  await page.keyboard.press("t");
  await page.keyboard.press("Escape");
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toHaveAttribute("data-presentation", "theater");
  await expect(
    overview.getByRole("button", { name: "Open review" }),
  ).toBeVisible();

  await page.keyboard.press("Control+l");
  const resumed = page.getByTestId("review-panel");
  await expect(resumed).toHaveAttribute("data-review-presentation", "theater");
  await expect(page.getByTestId("review-theater-window")).toBeVisible();
  await expect(resumed.getByText(front)).toBeVisible();
});

test("Ctrl+L resumes from a Focus summary in Focus", async ({
  page,
  request,
}) => {
  const { review, front } = await openReview(page, request);
  await review.focus();
  await page.keyboard.press("o");
  await page.keyboard.press("Escape");
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toHaveAttribute("data-presentation", "focus");

  await page.keyboard.press("Control+l");
  const resumed = page.getByTestId("review-panel");
  await expect(resumed).toHaveAttribute("data-review-presentation", "focus");
  await expect(resumed.getByText(front)).toBeVisible();
});

test("Theater close and outside click exit the presented summary", async ({
  page,
  request,
}) => {
  const { review } = await openReview(page, request);
  await review.focus();
  await page.keyboard.press("t");
  await page.keyboard.press("Escape");
  const overview = page.getByTestId("overview-panel");
  const summaryWindow = page.getByTestId("overview-theater-window");
  await expect(summaryWindow).toBeVisible();

  await summaryWindow
    .getByRole("button", { name: "Close review summary" })
    .click();
  await expect(summaryWindow).toHaveCount(0);
  await expect(overview).toHaveAttribute("data-presentation", "normal");

  await overview.getByRole("button", { name: "Open review" }).click();
  const reopened = page.getByTestId("review-panel");
  await expect(reopened).toHaveAttribute("data-review-presentation", "normal");
  await reopened.focus();
  await page.keyboard.press("t");
  await page.keyboard.press("Escape");
  await expect(summaryWindow).toBeVisible();
  // A primary-button press on the scrim outside the window exits the mode.
  await page.mouse.click(5, 5);
  await expect(summaryWindow).toHaveCount(0);
  await expect(overview).toHaveAttribute("data-presentation", "normal");
  await expect(overview).toBeVisible();
});

test("Focus hands off to the Overview without an uncovered frame", async ({
  page,
  request,
}) => {
  await delayOverviewModule(page);
  const { review } = await openReview(page, request);
  await review.focus();
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");

  const frames = await recordEscapeFrames(page, async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("overview-panel")).toHaveAttribute(
      "data-presentation",
      "focus",
    );
  });
  expect(frames.length).toBeGreaterThan(0);
  expect(frames.every((frame) => frame.presented)).toBe(true);
});

test("Theater hands off to the Overview without a scrim gap", async ({
  page,
  request,
}) => {
  await delayOverviewModule(page);
  const { review } = await openReview(page, request);
  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");

  const frames = await recordEscapeFrames(page, async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("overview-panel")).toHaveAttribute(
      "data-presentation",
      "theater",
    );
  });
  expect(frames.length).toBeGreaterThan(0);
  expect(frames.every((frame) => frame.presented && frame.scrim)).toBe(true);
});

test("Escape on a graded pause shows the Overview inside Theater", async ({
  page,
  request,
}) => {
  await openReview(page, request);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("settings-panel");
  const toggle = settings.getByTestId("review-next-card-toggle");
  await expect(toggle).toBeVisible();
  await toggle.check();
  await expect(toggle).toBeChecked();

  await openActivityPanel(page, "Review", "Review");
  const pausedReview = page.getByTestId("review-panel");
  await expect(pausedReview.getByRole("button", { name: "Show answer" })).toBeVisible();
  await pausedReview.focus();
  await page.keyboard.press("t");
  await expect(pausedReview).toHaveAttribute(
    "data-review-presentation",
    "theater",
  );
  await pausedReview.getByRole("button", { name: "Show answer" }).click();
  await pausedReview.getByRole("button", { name: /Good/ }).click();
  await expect(pausedReview.getByTestId("review-next")).toBeVisible();

  // Escape applies the held queue and opens the summary in the same mode.
  await page.keyboard.press("Escape");
  await expect(pausedReview).toHaveCount(0);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toHaveAttribute("data-presentation", "theater");
  await expect(page.getByTestId("overview-theater-window")).toBeVisible();
});

test("the command palette drives the modes and typing does not", async ({
  page,
  request,
}) => {
  const { review } = await openReview(page, request);
  await review.focus();

  await page.keyboard.press("Control+k");
  const paletteInput = page.getByPlaceholder("Type a command…");
  await expect(paletteInput).toBeVisible();
  await paletteInput.fill("Review: Focus mode");
  await page.keyboard.press("Enter");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");

  // A typed t in a dialog is text, not the Theater shortcut.
  await page.keyboard.press("Control+k");
  await paletteInput.fill("t");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  await page.keyboard.press("Escape");
  await expect(paletteInput).toHaveCount(0);

  await page.keyboard.press("Control+k");
  await paletteInput.fill("Review: Exit focus/theater");
  await page.keyboard.press("Enter");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
});

test("E opens the editor from Focus", async ({ page, request }) => {
  const { review } = await openReview(page, request);
  // Enter Focus from the header button; the controls chip expands the header.
  await review
    .getByRole("button", { name: /review controls/ })
    .hover();
  await review.getByTestId("review-focus-mode").click();
  await expect(review).toHaveAttribute("data-review-presentation", "focus");

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("review-panel")).toHaveAttribute(
    "data-review-presentation",
    "focus",
  );
});

test("a child pane returns to the same presentation mode", async ({
  page,
  request,
}) => {
  const { review } = await openReview(page, request);
  await review.focus();

  const openEditor = async () => {
    await review
      .getByRole("button", { name: "Card actions", exact: true })
      .click();
    const menu = page.getByRole("dialog", { name: "Card actions" });
    await menu.getByRole("tab", { name: "Note", exact: true }).click();
    await menu.getByRole("button", { name: "Edit note", exact: true }).click();
    const notes = page.getByTestId("notes-panel");
    await expect(notes).toBeVisible();
    return notes;
  };

  // Focus survives the Notes editor round trip.
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");

  let notes = await openEditor();
  // The child itself opens in the normal dock; only the return keeps the mode.
  await expect(page.getByTestId("review-theater-window")).toHaveCount(0);
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  const focused = page.getByTestId("review-panel");
  await expect(focused).toHaveAttribute("data-review-presentation", "focus");

  // Theater survives it too, including the scrim and floating window.
  await focused.focus();
  await page.keyboard.press("t");
  await expect(focused).toHaveAttribute("data-review-presentation", "theater");

  notes = await openEditor();
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  const theaterReview = page.getByTestId("review-panel");
  await expect(theaterReview).toHaveAttribute(
    "data-review-presentation",
    "theater",
  );
  await expect(page.getByTestId("review-theater-window")).toBeVisible();
  await expect(page.getByTestId("review-theater-scrim")).toBeVisible();

  await theaterReview.focus();
  await page.keyboard.press("t");
  await expect(theaterReview).toHaveAttribute("data-review-presentation", "normal");

  // A non-editor child (Browse) returns the mode through pane history.
  await page.keyboard.press("o");
  await expect(theaterReview).toHaveAttribute("data-review-presentation", "focus");
  await page.keyboard.press("Control+k");
  const paletteInput = page.getByPlaceholder("Type a command…");
  await paletteInput.fill("Open Browse panel");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("browse-panel")).toBeVisible();
  await page.getByRole("button", { name: "Previous pane" }).click();
  const browsed = page.getByTestId("review-panel");
  await expect(browsed).toHaveAttribute("data-review-presentation", "focus");
});

test("the reading column centers in the card width in Focus and Theater", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Column deck ${stamp}`);
  const front = `Column card ${stamp}`;
  const back = Array.from(
    { length: 40 },
    (_, index) => `Long answer line ${index + 1} to force the body scrollbar.`,
  ).join("\n");
  await createCard(request, deckId, front, back);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await page.waitForTimeout(300);

  const columnGeometry = async () =>
    page.evaluate(() => {
      const body = document.querySelector('[data-testid="review-card-body"]');
      const column = document.querySelector(
        '[data-testid="review-card-column"]',
      );
      if (!(body instanceof HTMLElement) || !(column instanceof HTMLElement)) {
        return null;
      }
      const bodyRect = body.getBoundingClientRect();
      const columnRect = column.getBoundingClientRect();
      const contentLeft = bodyRect.left + body.clientLeft;
      const contentRight = contentLeft + body.clientWidth;
      return {
        leftGap: columnRect.left - contentLeft,
        rightGap: contentRight - columnRect.right,
        columnWidth: columnRect.width,
        clientWidth: body.clientWidth,
        scrollbarWidth: body.offsetWidth - body.clientWidth,
        overflowing: body.scrollHeight > body.clientHeight,
      };
    });

  const expectCentered = async (label: string) => {
    const geometry = await columnGeometry();
    expect(geometry, label).not.toBeNull();
    expect(geometry!.leftGap, `${label} left gutter`).toBeGreaterThan(20);
    expect(
      Math.abs(geometry!.leftGap - geometry!.rightGap),
      `${label} gutters match`,
    ).toBeLessThanOrEqual(1);
    expect(geometry!.columnWidth, `${label} capped width`).toBeLessThan(
      geometry!.clientWidth - 20,
    );
    return geometry!;
  };

  await review.focus();
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  await expectCentered("focus front");

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Long answer line 1", { exact: false })).toBeVisible();

  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  await expect(page.getByTestId("review-theater-window")).toBeVisible();
  const theaterGeometry = await expectCentered("theater back");
  // Headless Chromium may use overlay scrollbars (width 0); centering is
  // still checked against clientWidth, which excludes any layout scrollbar.
  expect(theaterGeometry.overflowing).toBe(true);
});
