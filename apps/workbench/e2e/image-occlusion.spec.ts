import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
} from "./support/activity";
import { dismissReviewSummary } from "./support/review";
import { expectFieldValue } from "./support/fields";
import { PNG_1X1, TALL_PNG } from "./support/media";
import { setBrowserEditorOpen } from "./support/settings";


// Opening the Browser editor pane persists an account setting. Restore it so
// later specs still see the selection bar in a closed-pane Browser.
test.afterEach(async ({ request }) => {
  await setBrowserEditorOpen(request, false);
});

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
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const created = await request.post(`/v1/decks`, {
    data: { name, preset_id: decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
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

async function chooseNoteType(notes: Locator, name: string) {
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: new RegExp(`^${name}`) }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(picker).toHaveCount(0);
}

async function rectCorners(
  locator: Locator,
): Promise<[number, number][] | null> {
  return locator.evaluate((element) => {
    const rect = element as SVGRectElement;
    const matrix = rect.getScreenCTM();
    if (!matrix) {
      return null;
    }
    const x = rect.x.baseVal.value;
    const y = rect.y.baseVal.value;
    const width = rect.width.baseVal.value;
    const height = rect.height.baseVal.value;
    return (
      [
        [x, y],
        [x + width, y],
        [x + width, y + height],
        [x, y + height],
      ] as [number, number][]
    ).map(([px, py]) => {
      const point = new DOMPoint(px, py).matrixTransform(matrix);
      return [point.x, point.y] as [number, number];
    });
  });
}

/** A rotated rectangle stays a rectangle: equal opposite sides and right angles. */
function expectRigidRectangle(corners: [number, number][] | null): void {
  expect(corners).not.toBeNull();
  if (!corners) {
    throw new Error("No rectangle corners");
  }
  const [p0, p1, p2, p3] = corners;
  if (!p0 || !p1 || !p2 || !p3) {
    throw new Error("Incomplete rectangle corners");
  }
  const side = (a: [number, number], b: [number, number]) => [
    b[0] - a[0],
    b[1] - a[1],
  ];
  const length = (v: number[]) => Math.hypot(v[0] ?? 0, v[1] ?? 0);
  const dot = (a: number[], b: number[]) =>
    (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0);
  const sides = [side(p0, p1), side(p1, p2), side(p2, p3), side(p3, p0)];
  expect(Math.abs(length(sides[0]!) - length(sides[2]!))).toBeLessThan(1);
  expect(Math.abs(length(sides[1]!) - length(sides[3]!))).toBeLessThan(1);
  expect(Math.abs(dot(sides[0]!, sides[1]!))).toBeLessThan(1);
}

test.use({ viewport: { width: 1280, height: 900 } });

test("pasting or dropping an image fills the occlusion canvas", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Image Occlusion");
  const editor = notes.getByTestId("image-occlusion-editor");
  await expect(editor).toBeVisible();

  await editor.evaluate((element, base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const file = new File([bytes], "pasted.png", { type: "image/png" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
  }, PNG_1X1.toString("base64"));
  await expect(editor.locator("img[data-media-id]")).toBeVisible();

  await editor.evaluate((element, base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const file = new File([bytes], "dropped.png", { type: "image/png" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    element.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
  }, TALL_PNG.toString("base64"));
  await expect(editor.locator("img[data-media-id]")).toBeVisible();
});

test("an Image Occlusion note uploads an image, draws a mask, and saves", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Image Occlusion");
  const editor = notes.getByTestId("image-occlusion-editor");
  await expect(editor).toBeVisible();
  await expect(
    editor.getByRole("button", { name: "Help for Image Occlusion" }),
  ).toBeVisible();

  // The standard toolbar stays; it hosts the mask-editor toggle and reset.
  await expect(
    notes.locator('[role="toolbar"][aria-label="Card editing"]'),
  ).toBeVisible();
  const toolbarToggle = notes.getByRole("button", {
    name: "Toggle mask editor",
  });
  const toolbarReset = notes.getByRole("button", {
    name: "Reset image occlusion",
  });
  await expect(toolbarToggle).toBeVisible();
  await expect(toolbarReset).toBeVisible();
  await expect(toolbarToggle.locator("svg")).toHaveCount(1);
  await expect(toolbarReset.locator("svg")).toHaveCount(1);
  await expect(toolbarToggle).toHaveAttribute("aria-pressed", "true");
  await expect(toolbarToggle).toHaveAttribute(
    "title",
    "Toggle Mask Editor (Ctrl+Alt+Shift+M)",
  );
  const toggleBackground = await toolbarToggle.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  expect(toggleBackground).not.toBe("rgba(0, 0, 0, 0)");

  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await editor.getByTestId("occlusion-image-input").setInputFiles({
    name: "tall.png",
    mimeType: "image/png",
    buffer: TALL_PNG,
  });
  const surface = editor.getByTestId("occlusion-surface");
  await expect(surface).toBeVisible();
  const image = editor.locator("img[data-media-id]");
  await expect(image).toBeVisible();

  // The canvas area fills the editor pane and the image is fitted at 100%.
  const formHeight = await editor.evaluate(
    (root) => (root.parentElement as HTMLElement | null)?.clientHeight ?? 0,
  );
  const areaBox = await editor
    .getByTestId("occlusion-canvas-area")
    .boundingBox();
  const viewportBox = await editor
    .getByTestId("occlusion-canvas-viewport")
    .boundingBox();
  expect(areaBox).not.toBeNull();
  expect(viewportBox).not.toBeNull();
  if (areaBox) {
    expect(Math.abs(areaBox.height - formHeight)).toBeLessThanOrEqual(4);
  }
  const imageBox = await image.boundingBox();
  const stageBox = await editor.getByTestId("occlusion-stage").boundingBox();
  const surfaceBox = await surface.boundingBox();
  expect(imageBox).not.toBeNull();
  expect(stageBox).not.toBeNull();
  expect(surfaceBox).not.toBeNull();
  if (!imageBox || !stageBox || !surfaceBox) {
    return;
  }
  expect(Math.abs(stageBox.width - imageBox.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(surfaceBox.width - imageBox.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(surfaceBox.height - imageBox.height)).toBeLessThanOrEqual(1);
  if (viewportBox) {
    expect(imageBox.width).toBeLessThanOrEqual(viewportBox.width + 1);
    expect(imageBox.height).toBeLessThanOrEqual(viewportBox.height + 1);
  }
  await expect(editor.getByText("100%")).toHaveCount(0);

  const drawingBox = await surface.boundingBox();
  expect(drawingBox).not.toBeNull();
  if (!drawingBox) {
    return;
  }
  const box = drawingBox;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(editor.locator("g[data-shape-id]")).toHaveCount(1);

  // Anki's six-tool rail and mask toolbar.
  const rail = editor.getByRole("toolbar", { name: "Mask tools" });
  await expect(rail.getByRole("button")).toHaveCount(6);
  for (const [index, label] of [
    "Select",
    "Rectangle",
    "Ellipse",
    "Polygon",
    "Text",
    "Fill",
  ].entries()) {
    await expect(rail.getByRole("button").nth(index)).toHaveAttribute(
      "aria-label",
      label,
    );
  }
  const actions = editor.getByRole("toolbar", { name: "Mask actions" });
  for (const label of [
    "Image occlusion mode",
    "Undo",
    "Redo",
    "Zoom out",
    "Zoom in",
    "Reset zoom",
    "Toggle translucency",
    "Delete selected",
    "Duplicate selected",
    "Group selected",
    "Ungroup selected",
    "Select all",
    "Alignment",
  ]) {
    await expect(
      actions.getByRole("button", { name: label, exact: true }),
    ).toBeVisible();
  }
  for (const label of [
    "Freehand",
    "Arrow",
    "Grid",
    "Toggle mask visibility",
    "Card mask color",
    "Card opacity",
  ]) {
    await expect(editor.getByRole("button", { name: label })).toHaveCount(0);
    await expect(editor.getByLabel(label)).toHaveCount(0);
  }

  // Anki mask defaults: pale yellow fill, dark hairline border, opaque.
  const drawnImageBox = await image.boundingBox();
  const maskStyle = await editor
    .locator("g[data-shape-id]")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        fill: style.fill,
        fillOpacity: style.fillOpacity,
        stroke: style.stroke,
      };
    });
  expect(maskStyle.fill).toBe("rgb(255, 235, 162)");
  expect(maskStyle.fillOpacity).toBe("1");
  expect(maskStyle.stroke).toBe("rgb(33, 33, 33)");
  const maskRect = await editor
    .locator("[data-shape-id] rect")
    .first()
    .evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
    });
  expect(drawnImageBox).not.toBeNull();
  if (drawnImageBox) {
    expect(maskRect.x).toBeGreaterThanOrEqual(drawnImageBox.x - 1);
    expect(maskRect.y).toBeGreaterThanOrEqual(drawnImageBox.y - 1);
    expect(maskRect.x + maskRect.w).toBeLessThanOrEqual(
      drawnImageBox.x + drawnImageBox.width + 1,
    );
    expect(maskRect.y + maskRect.h).toBeLessThanOrEqual(
      drawnImageBox.y + drawnImageBox.height + 1,
    );
  }

  // The selection stroke must stay a hairline. Without vector-effect on the
  // shape elements, a 2px stroke is scaled by the 0..1 viewBox into a huge
  // band that covers the image (the original bug).
  const outsideMaskHit = await editor.evaluate((root) => {
    const stage = root.querySelector('[data-testid="occlusion-stage"]');
    const rect = stage?.getBoundingClientRect();
    if (!rect) {
      return null;
    }
    const element = document.elementFromPoint(
      rect.x + rect.width * 0.8,
      rect.y + rect.height * 0.3,
    );
    return {
      tag: element?.tagName ?? "",
      shapeId: element?.getAttribute("data-shape-id") ?? "",
    };
  });
  expect(outsideMaskHit?.shapeId ?? "").toBe("");

  // The new shape is selected with resize handles, so it can be changed
  // immediately instead of staying at the drawn size.
  const handle = editor.locator('[data-handle="se"]');
  await expect(handle).toHaveCount(1);
  const handleBox = await handle.boundingBox();
  expect(handleBox).not.toBeNull();
  if (handleBox) {
    await page.mouse.move(
      handleBox.x + handleBox.width / 2,
      handleBox.y + handleBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(handleBox.x - 40, handleBox.y - 40, { steps: 5 });
    await page.mouse.up();
  }
  await expect(editor.locator("g[data-shape-id]")).toHaveCount(1);

  // The selection has a rotation handle; dragging it rotates the mask and the
  // rotation is saved as the shape's angle. The shape stays selected after the
  // resize gesture above, and the selection layer intercepts clicks on the mask.
  const rotateHandle = editor.getByRole("button", {
    name: "Rotate selection",
  });
  await expect(rotateHandle).toHaveCount(1);
  const rotateBox = await rotateHandle.boundingBox();
  expect(rotateBox).not.toBeNull();
  if (rotateBox) {
    const startX = rotateBox.x + rotateBox.width / 2;
    const startY = rotateBox.y + rotateBox.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 70, startY + 45, { steps: 5 });
    await page.mouse.up();
  }
  await expect(
    editor.locator("g[data-shape-id]").first(),
  ).toHaveAttribute("transform", /matrix\(/);
  expectRigidRectangle(
    await rectCorners(editor.locator("g[data-shape-id] rect").first()),
  );

  await editor.getByRole("button", { name: "Delete selected" }).click();
  await expect(editor.locator("g[data-shape-id]")).toHaveCount(0);

  await editor.getByTestId("occlusion-surface").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Control+z");
  await expect(editor.locator("g[data-shape-id]")).toHaveCount(1);

  // Header lives in the fields view reached from the mask-editor toggle.
  await notes.getByRole("button", { name: "Toggle mask editor" }).click();
  await expect(editor).toBeHidden();
  await notes.getByLabel("header", { exact: true }).fill("Cell");
  await notes.getByRole("button", { name: "Save", exact: true }).click();

  // Saving remounts the IO editor with the media already cached; the image must
  // still report ready instead of sticking on the loading overlay.
  await notes.getByRole("button", { name: "Toggle mask editor" }).click();
  await expect(editor).toBeVisible();
  await expect(editor.locator("img[data-media-id]")).toBeVisible();
  await expect(editor.getByText("Loading image…")).toHaveCount(0);
  const savedStage = await editor.getByTestId("occlusion-stage").boundingBox();
  expect(savedStage?.width ?? 0).toBeGreaterThan(0);
  expect(savedStage?.height ?? 0).toBeGreaterThan(0);

  await expect(preview.getByTestId("occlusion-card").first()).toBeVisible();
  await expect(preview.getByText("Cell").first()).toBeVisible();
  await expect(preview.locator('[data-hidden="true"]')).toHaveCount(1);

  const previewImages = preview.locator("img[data-media-id]");
  await expect(previewImages).toHaveCount(1);
  await expect(previewImages.first()).toBeVisible();
  const previewImageBox = await previewImages.first().boundingBox();
  const previewMask = await preview
    .locator("[data-shape-id] rect")
    .first()
    .evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
    });
  if (previewImageBox) {
    expect(previewImageBox.height).toBeGreaterThan(0);
    expect(previewMask.x).toBeGreaterThanOrEqual(previewImageBox.x - 1);
    expect(previewMask.y).toBeGreaterThanOrEqual(previewImageBox.y - 1);
    expect(previewMask.x + previewMask.w).toBeLessThanOrEqual(
      previewImageBox.x + previewImageBox.width + 1,
    );
    expect(previewMask.y + previewMask.h).toBeLessThanOrEqual(
      previewImageBox.y + previewImageBox.height + 1,
    );
    expect(previewMask.w).toBeGreaterThan(0);
    expect(previewMask.h).toBeGreaterThan(0);
  }
  expectRigidRectangle(
    await rectCorners(preview.locator("[data-shape-id] rect").first()),
  );

  // The Back tab renders the real revealed state: the target mask is unmasked.
  await preview.getByRole("tab", { name: "Back" }).click();
  await expect(preview.locator('[data-hidden="true"]')).toHaveCount(0);
});

test("a basic note keeps the text formatting toolbar", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New", exact: true }).click();
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: /^Basic \d+ notes$/ }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();

  await expect(
    notes.locator('[role="toolbar"][aria-label="Card editing"]'),
  ).toBeVisible();
  await expect(
    notes.getByRole("button", { name: "Toggle mask editor" }),
  ).toHaveCount(0);
  await expect(
    notes.getByRole("button", { name: "Reset image occlusion" }),
  ).toHaveCount(0);
});

test("toggles between the mask editor and the note fields", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Image Occlusion");

  const editor = notes.getByTestId("image-occlusion-editor");
  const toggle = notes.getByRole("button", { name: "Toggle mask editor" });
  await expect(editor).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  await toggle.click();
  await expect(editor).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(notes.getByLabel("header", { exact: true })).toBeVisible();
  await expect(notes.getByLabel("back_extra", { exact: true })).toBeVisible();
  await expect(notes.getByLabel("comments", { exact: true })).toBeVisible();

  // The ordinary formatting toolbar targets these fields.
  const header = notes.getByLabel("header", { exact: true });
  await header.fill("Cell");
  await header.press("Control+a");
  await notes.getByRole("button", { name: "Bold" }).click();
  await expectFieldValue(header, "**Cell**");

  await page.keyboard.press("Control+Alt+Shift+M");
  await expect(editor).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(notes.getByLabel("header", { exact: true })).toHaveCount(0);
  const restored = await editor.boundingBox();
  expect(restored?.height ?? 0).toBeGreaterThan(0);
});

test("resets the image occlusion after confirmation", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Image Occlusion");

  const editor = notes.getByTestId("image-occlusion-editor");
  const reset = notes.getByRole("button", { name: "Reset image occlusion" });
  await expect(reset).toBeDisabled();

  await editor.getByTestId("occlusion-image-input").setInputFiles({
    name: "tall.png",
    mimeType: "image/png",
    buffer: TALL_PNG,
  });
  const surface = editor.getByTestId("occlusion-surface");
  await expect(surface).toBeVisible();
  await expect(reset).toBeEnabled();

  const box = await surface.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, {
      steps: 5,
    });
    await page.mouse.up();
  }
  await expect(editor.locator("g[data-shape-id]")).toHaveCount(1);

  const dialogs: string[] = [];
  page.once("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.accept();
  });
  await reset.click();
  expect(dialogs[0]).toContain("reset this image occlusion");

  await expect(
    editor.getByText(
      "Choose a PNG, JPEG, WebP, or SVG image to start masking.",
    ),
  ).toBeVisible();
  await expect(editor.locator("img[data-media-id]")).toHaveCount(0);
  await expect(reset).toBeDisabled();
});

test("matches Anki selection, alignment, opacity, mode, zoom, and pan", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Image Occlusion");
  const editor = notes.getByTestId("image-occlusion-editor");
  await editor.getByTestId("occlusion-image-input").setInputFiles({
    name: "tall.png",
    mimeType: "image/png",
    buffer: TALL_PNG,
  });
  const surface = editor.getByTestId("occlusion-surface");
  await expect(surface).toBeVisible();
  const box = await surface.boundingBox();
  expect(box).not.toBeNull();
  if (!box) {
    return;
  }
  const draw = async (x1: number, y1: number, x2: number, y2: number) => {
    await page.keyboard.press("r");
    await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, {
      steps: 5,
    });
    await page.mouse.up();
  };
  await draw(0.1, 0.1, 0.3, 0.3);
  await draw(0.6, 0.6, 0.8, 0.8);
  const maskShapes = editor.locator("g[data-shape-id]");
  await expect(maskShapes).toHaveCount(2);

  // Select all, group, then clicking one member selects the whole group.
  await page.keyboard.press("s");
  await page.keyboard.press("a");
  await page.keyboard.press("g");
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.05);
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await expect(editor.locator('g[data-selected="true"]')).toHaveCount(2);

  // Align left uses the selection bounds.
  await editor.getByRole("button", { name: "Alignment" }).click();
  await editor.getByRole("menuitem", { name: /Align Left/ }).click();
  const rectXs = await editor
    .locator("g[data-shape-id] rect")
    .evaluateAll((elements) =>
      elements.map((element) => Number(element.getAttribute("x"))),
    );
  expect(rectXs).toHaveLength(2);
  expect(Math.abs((rectXs[0] ?? 0) - (rectXs[1] ?? 0))).toBeLessThan(0.001);

  // The eye toggles 100% <-> 40% opacity.
  const firstMask = editor.locator("g[data-shape-id]").first();
  const fillOpacity = () =>
    firstMask.evaluate((element) => getComputedStyle(element).fillOpacity);
  await editor.getByRole("button", { name: "Toggle translucency" }).click();
  expect(await fillOpacity()).toBe("0.4");
  await editor.getByRole("button", { name: "Toggle translucency" }).click();
  expect(await fillOpacity()).toBe("1");

  // Mode dropdown includes all three modes.
  await editor.getByRole("button", { name: "Image occlusion mode" }).click();
  const revealAll = editor.getByRole("menuitemradio", {
    name: "Hide all, reveal all",
  });
  await expect(revealAll).toHaveAttribute("aria-checked", "false");
  await revealAll.click();
  await editor.getByRole("button", { name: "Image occlusion mode" }).click();
  await expect(
    editor.getByRole("menuitemradio", { name: "Hide all, reveal all" }),
  ).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // Tool keys, zoom keys, Ctrl+wheel, and Space-drag pan.
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.02);
  await page.keyboard.press("e");
  await expect(
    editor.getByRole("button", { name: "Ellipse", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("s");

  const stage = editor.getByTestId("occlusion-stage");
  const startWidth = (await stage.boundingBox())?.width ?? 0;
  await page.keyboard.press("]");
  await expect
    .poll(async () => (await stage.boundingBox())?.width ?? 0)
    .toBeGreaterThan(startWidth);
  const zoomedWidth = (await stage.boundingBox())?.width ?? 0;
  await page.keyboard.press("[");
  await expect
    .poll(async () => (await stage.boundingBox())?.width ?? 0)
    .toBeLessThan(zoomedWidth);
  await page.keyboard.press("f");
  await expect
    .poll(async () => Math.round((await stage.boundingBox())?.width ?? 0))
    .toBe(Math.round(startWidth));

  await page.keyboard.press("]");
  await page.keyboard.press("]");
  await page.keyboard.press("]");
  const zoomedOutWidth = (await stage.boundingBox())?.width ?? 0;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await expect
    .poll(async () => (await stage.boundingBox())?.width ?? 0)
    .toBeGreaterThan(zoomedOutWidth);

  const viewport = editor.getByTestId("occlusion-canvas-viewport");
  const scrollBefore = await viewport.evaluate((element) => element.scrollTop);
  const viewportBox = await viewport.boundingBox();
  expect(viewportBox).not.toBeNull();
  if (viewportBox) {
    await page.keyboard.down("Space");
    await page.mouse.move(
      viewportBox.x + viewportBox.width / 2,
      viewportBox.y + viewportBox.height * 0.8,
    );
    await page.mouse.down();
    await page.mouse.move(
      viewportBox.x + viewportBox.width / 2,
      viewportBox.y + viewportBox.height * 0.2,
      { steps: 5 },
    );
    await page.mouse.up();
    await page.keyboard.up("Space");
  }
  await expect
    .poll(async () => viewport.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(scrollBefore);
});

test("fills masks with the Anki colour picker", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Image Occlusion");
  const editor = notes.getByTestId("image-occlusion-editor");
  await editor.getByTestId("occlusion-image-input").setInputFiles({
    name: "tall.png",
    mimeType: "image/png",
    buffer: TALL_PNG,
  });
  const surface = editor.getByTestId("occlusion-surface");
  await expect(surface).toBeVisible();
  const box = await surface.boundingBox();
  expect(box).not.toBeNull();
  if (!box) {
    return;
  }
  const draw = async (x1: number, y1: number, x2: number, y2: number) => {
    await page.keyboard.press("r");
    await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, {
      steps: 5,
    });
    await page.mouse.up();
  };
  await draw(0.1, 0.1, 0.3, 0.3);
  await draw(0.6, 0.6, 0.8, 0.8);
  await page.keyboard.press("s");
  await page.keyboard.press("a");
  await page.keyboard.press("g");

  await editor.getByRole("button", { name: "Fill", exact: true }).click();
  const picker = editor.getByRole("dialog", { name: "Fill colour" });
  await expect(picker).toBeVisible();
  await expect(picker.getByLabel("More colors")).toHaveAttribute(
    "type",
    "color",
  );
  await expect(
    picker.getByRole("button", { name: /^Basic colour/ }),
  ).toHaveCount(48);
  await picker
    .getByRole("button", { name: "Basic colour #ff0000" })
    .click();
  await expect(picker).toHaveCount(0);
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await expect(
    editor.locator('g[data-shape-id][data-fill="#ff0000"]'),
  ).toHaveCount(2);
  const fill = await editor
    .locator("g[data-shape-id]")
    .first()
    .evaluate((element) => getComputedStyle(element).fill);
  expect(fill).toBe("rgb(255, 0, 0)");

  // Reopen for the custom palette and hex entry.
  await editor.getByRole("button", { name: "Fill", exact: true }).click();
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "Add current" }).click();
  await expect(
    picker.getByRole("button", { name: "Custom colour #ff0000" }),
  ).toBeVisible();
  const stored = await page.evaluate(() =>
    localStorage.getItem("fsrs-cards.io.custom-colours"),
  );
  expect(stored).toContain("#ff0000");
  const hex = picker.getByLabel("Fill hex colour");
  await hex.fill("#00ff00");
  await hex.press("Enter");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);

  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await expect(
    editor.locator('g[data-shape-id][data-fill="#00ff00"]'),
  ).toHaveCount(2);

  await editor.focus();
  await page.keyboard.press("Control+z");
  await expect(
    editor.locator('g[data-shape-id][data-fill="#ff0000"]'),
  ).toHaveCount(2);

  // New masks still start with Anki's stock fill.
  await draw(0.4, 0.4, 0.5, 0.5);
  await expect(editor.locator("g[data-shape-id]").last()).toHaveAttribute(
    "data-fill",
    "#ffeba2",
  );
});

test("creates and edits Anki-style text objects", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Image Occlusion");
  const editor = notes.getByTestId("image-occlusion-editor");
  await editor.getByTestId("occlusion-image-input").setInputFiles({
    name: "tall.png",
    mimeType: "image/png",
    buffer: TALL_PNG,
  });
  const surface = editor.getByTestId("occlusion-surface");
  await expect(surface).toBeVisible();
  const box = await surface.boundingBox();
  expect(box).not.toBeNull();
  if (!box) {
    return;
  }
  // A card needs a mask; draw one first.
  await page.keyboard.press("r");
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3, {
    steps: 5,
  });
  await page.mouse.up();

  await page.keyboard.press("t");
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.6);
  const input = editor.getByLabel("Annotation text");
  await expect(input).toBeVisible();
  await expect(input).toHaveValue("text");
  const selection = await input.evaluate((element) => {
    const field = element as HTMLInputElement;
    return [field.selectionStart, field.selectionEnd, field.value.length];
  });
  expect(selection).toEqual([0, 4, 4]);
  const draftStyle = await input.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      color: style.color,
      font: style.fontFamily,
      size: Number.parseFloat(style.fontSize),
    };
  });
  expect(draftStyle.background).toBe("rgb(255, 255, 255)");
  expect(draftStyle.color).toBe("rgb(0, 0, 0)");
  expect(draftStyle.font).toContain("Arial");
  expect(draftStyle.size).toBeGreaterThanOrEqual(30);

  await input.fill("Line one\nLine two");
  await input.press("Control+Enter");
  const label = editor.getByText(/Line one/).first();
  await expect(label).toBeVisible();
  expect(await label.evaluate((element) => element.textContent)).toBe(
    "Line one\nLine two",
  );
  const labelStyle = await label.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      color: style.color,
      font: style.fontFamily,
      size: Number.parseFloat(style.fontSize),
    };
  });
  expect(labelStyle.background).toBe("rgb(255, 255, 255)");
  expect(labelStyle.color).toBe("rgb(0, 0, 0)");
  expect(labelStyle.font).toContain("Arial");

  // Double-click edits in place; Escape leaves it unchanged.
  await label.dblclick();
  await expect(editor.getByLabel("Annotation text")).toHaveValue(
    "Line one\nLine two",
  );
  await editor.getByLabel("Annotation text").press("Escape");
  await expect(editor.getByLabel("Annotation text")).toHaveCount(0);
  expect(await label.evaluate((element) => element.textContent)).toBe(
    "Line one\nLine two",
  );

  // Resizing the text scales its font size.
  await label.click();
  const handle = editor.locator('[data-handle="se"]');
  await expect(handle).toHaveCount(1);
  const handleBox = await handle.boundingBox();
  expect(handleBox).not.toBeNull();
  if (handleBox) {
    await page.mouse.move(
      handleBox.x + handleBox.width / 2,
      handleBox.y + handleBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(handleBox.x + 40, handleBox.y + 30, { steps: 5 });
    await page.mouse.up();
  }
  await expect
    .poll(async () =>
      label.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).fontSize),
      ),
    )
    .toBeGreaterThan(labelStyle.size);

  // Cancelling a new text draft creates nothing.
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.1);
  await page.keyboard.press("t");
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.2);
  await expect(editor.getByLabel("Annotation text")).toBeVisible();
  await editor.getByLabel("Annotation text").press("Escape");
  await expect(editor.getByLabel("Annotation text")).toHaveCount(0);

  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await notes.getByRole("button", { name: "Save", exact: true }).click();
  await expect(preview.getByText(/Line one/).first()).toBeVisible();
  const previewStyle = await preview
    .getByText(/Line one/)
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        color: style.color,
        font: style.fontFamily,
      };
    });
  expect(previewStyle.background).toBe("rgb(255, 255, 255)");
  expect(previewStyle.color).toBe("rgb(0, 0, 0)");
  expect(previewStyle.font).toContain("Arial");

  const previewMask = preview.locator("g[data-shape-id] rect").first();
  const maskStyle = await previewMask.evaluate((element) => {
    const style = getComputedStyle(element);
    return { stroke: style.stroke, strokeWidth: style.strokeWidth };
  });
  expect(maskStyle.stroke).toBe("rgb(33, 33, 33)");
  expect(maskStyle.strokeWidth).toBe("1px");
});

test("an Image Occlusion card renders its image in Review", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `IO review ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const uploaded = await request.post(`/v1/media`, {
    multipart: {
      file: {
        name: "io-review.png",
        mimeType: "image/png",
        buffer: TALL_PNG,
      },
    },
  });
  expect(uploaded.ok()).toBeTruthy();
  const { media_id: mediaId } = (await uploaded.json()) as {
    media_id: string;
  };
  const headerUpload = await request.post(`/v1/media`, {
    multipart: {
      file: {
        name: "io-header.png",
        mimeType: "image/png",
        buffer: TALL_PNG,
      },
    },
  });
  expect(headerUpload.ok()).toBeTruthy();
  const { media_id: headerMediaId } = (await headerUpload.json()) as {
    media_id: string;
  };
  const occlusion = JSON.stringify({
    version: 1,
    mode: "hide_all_guess_one",
    mask_color: "#ffeba2",
    mask_opacity: 1,
    shapes: [
      {
        id: "m1",
        kind: "rect",
        group: null,
        points: [
          [0.1, 0.1],
          [0.5, 0.5],
        ],
        angle: 0,
        fill: "#ffeba2",
      },
    ],
  });
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "image_occlusion",
      deck_id: deckId,
      fields: {
        occlusion,
        image: `![io](media:${mediaId})`,
        header: `![header](media:${headerMediaId})`,
      },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  const card = review.getByTestId("occlusion-card").first();
  await expect(card).toBeVisible();
  const image = card.locator("img[data-media-id]:not([data-media-kind])");
  await expect(image).toBeVisible();
  const imageBox = await image.boundingBox();
  expect(imageBox?.width ?? 0).toBeGreaterThan(0);
  expect(imageBox?.height ?? 0).toBeGreaterThan(0);
  const maskBox = await card
    .locator("[data-shape-id] rect")
    .first()
    .evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { w: rect.width, h: rect.height };
    });
  expect(maskBox.w).toBeGreaterThan(0);
  expect(maskBox.h).toBeGreaterThan(0);

  // A header image is ordinary Markdown content and opens; the raw occlusion
  // image must never open, or a learner could bypass the masks.
  const headerImage = card.locator('img[data-media-kind="image"]');
  await expect(headerImage).toBeVisible();
  await image.click();
  await expect(page.getByTestId("media-image-viewer")).toHaveCount(0);
  await headerImage.click();
  await expect(page.getByTestId("media-image-viewer")).toHaveCount(0);
  await headerImage.dblclick();
  const viewer = page.getByTestId("media-image-viewer");
  await expect(viewer).toBeVisible();
  await viewer.getByRole("button", { name: "Close image viewer" }).click();
  await expect(viewer).toHaveCount(0);

  await image.dblclick();
  await expect(viewer).toHaveCount(0);
});

test("an Image Occlusion note shows its image in the Browser editor", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckName = `IO browser ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const uploaded = await request.post(`/v1/media`, {
    multipart: {
      file: {
        name: "io-browser.png",
        mimeType: "image/png",
        buffer: TALL_PNG,
      },
    },
  });
  expect(uploaded.ok()).toBeTruthy();
  const { media_id: mediaId } = (await uploaded.json()) as {
    media_id: string;
  };
  const header = `IO browser ${suffix}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "image_occlusion",
      deck_id: deckId,
      fields: {
        occlusion: JSON.stringify({
          version: 1,
          mode: "hide_all_guess_one",
          mask_color: "#ffeba2",
          mask_opacity: 1,
          shapes: [
            {
              id: "m1",
              kind: "rect",
              group: null,
              points: [
                [0.1, 0.1],
                [0.5, 0.5],
              ],
              angle: 0,
              fill: "#ffeba2",
            },
          ],
        }),
        image: `![io](media:${mediaId})`,
        header,
      },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  await page.getByLabel("Search cards").fill(header);
  await page.getByLabel("Search cards").press("Enter");
  const row = browse.locator("tbody tr", { hasText: header });
  await expect(row).toBeVisible();
  await row.click();
  const showEditor = browse.getByRole("button", {
    name: "Show card editor pane",
  });
  if (await showEditor.isVisible()) {
    await showEditor.click();
  }
  const editor = browse.getByTestId("browser-edit-card");
  await expect(editor).toBeVisible();
  const stage = editor.getByTestId("occlusion-stage");
  const image = stage.locator("img[data-media-id]");
  await expect(image).toBeVisible();
  const imageBox = await image.boundingBox();
  expect(imageBox?.width ?? 0).toBeGreaterThan(0);
  expect(imageBox?.height ?? 0).toBeGreaterThan(0);
  const maskBox = await stage
    .locator("[data-shape-id] rect")
    .first()
    .evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { w: rect.width, h: rect.height };
    });
  expect(maskBox.w).toBeGreaterThan(0);
  expect(maskBox.h).toBeGreaterThan(0);
});

test("a saved Image Occlusion note explains a refused type change", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckId = await createDeck(request, `IO type change ${suffix}`);
  const uploaded = await request.post(`/v1/media`, {
    multipart: {
      file: {
        name: "io-type-change.png",
        mimeType: "image/png",
        buffer: TALL_PNG,
      },
    },
  });
  expect(uploaded.ok()).toBeTruthy();
  const { media_id: mediaId } = (await uploaded.json()) as {
    media_id: string;
  };
  const tag = `io-type-change-${suffix}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "image_occlusion",
      deck_id: deckId,
      tags: [tag],
      fields: {
        occlusion: JSON.stringify({
          version: 1,
          mode: "hide_all_guess_one",
          mask_color: "#ffeba2",
          mask_opacity: 1,
          shapes: [
            {
              id: "m1",
              kind: "rect",
              group: null,
              points: [
                [0.1, 0.1],
                [0.5, 0.5],
              ],
              angle: 0,
              fill: "#ffeba2",
            },
          ],
        }),
        image: `![io](media:${mediaId})`,
        header: `IO type change ${suffix}`,
      },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("button", { name: "Open…", exact: true }).click();
  const openNote = notes.getByRole("dialog", { name: "Open note" });
  await openNote.getByLabel("Search notes").fill(tag);
  await openNote.locator("li button").first().click();

  const typeButton = notes.getByRole("button", { name: "Note type" });
  await expect(typeButton).toContainText("Image Occlusion");
  await typeButton.click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  const basic = picker.getByRole("option", {
    name: /^Basic \+ Reversed/,
  });
  await expect(basic).toBeEnabled();
  await expect(basic).not.toContainText(
    "Image Occlusion notes cannot change note type.",
  );
  await expect(
    picker.getByText("Image Occlusion notes cannot change note type."),
  ).toHaveCount(0);

  await basic.click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  const message = picker.getByRole("alertdialog", {
    name: "Cannot change note type",
  });
  await expect(message).toBeVisible();
  await expect(message).toContainText(
    "Image Occlusion notes cannot change note type.",
  );
  await expect(message).toContainText(
    "The note keeps its current type: Image Occlusion.",
  );
  await expect(picker).toBeVisible();

  await message.getByRole("button", { name: "Close" }).click();
  await expect(message).toHaveCount(0);
  await expect(picker).toBeVisible();
  await expect(
    picker.getByRole("option", { name: /^Image Occlusion/ }).first(),
  ).toHaveAttribute("aria-selected", "true");

  // Enter from the filter and double-click reach the same message.
  const filter = picker.getByLabel("Filter note types");
  await filter.fill("basic + reversed");
  await filter.press("Enter");
  await expect(message).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(message).toHaveCount(0);
  await expect(picker).toBeVisible();

  await basic.dblclick();
  await expect(message).toBeVisible();
  await message.getByRole("button", { name: "Close" }).click();
  await expect(message).toHaveCount(0);

  await picker.getByRole("button", { name: "Cancel" }).click();
  await expect(picker).toHaveCount(0);
  await expect(typeButton).toContainText("Image Occlusion");
});
