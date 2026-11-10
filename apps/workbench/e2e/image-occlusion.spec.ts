import { expect, test, type Locator } from "@playwright/test";

import { PNG_1X1, TALL_PNG } from "./support/media";

async function chooseNoteType(notes: Locator, name: string) {
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: new RegExp(`^${name}`) }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(picker).toHaveCount(0);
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

  // Image Occlusion notes do not use the ordinary text-formatting toolbar, so
  // the scroll area starts at the occlusion editor.
  await expect(
    notes.locator('[role="toolbar"][aria-label="Card editing"]'),
  ).toBeHidden();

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
  await expect(editor.getByText("100%")).toBeVisible();

  // Zoom in once so the resize handles stay comfortably clickable.
  await editor.getByRole("button", { name: "Zoom in" }).click();
  await expect(editor.getByText("125%")).toBeVisible();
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
  await expect(editor.getByText(/1 mask/)).toBeVisible();

  const drawnImageBox = await image.boundingBox();
  await expect(editor.getByText(/1 mask/)).toBeVisible();

  // Editor masks follow the option bar's color and opacity (10%..100%) and
  // carry a hairline black border, matching the saved card.
  const opacity = editor.getByLabel("Card opacity");
  await expect(opacity).toHaveAttribute("min", "0.1");
  await expect(opacity).toHaveAttribute("max", "1");
  await editor.getByLabel("Card mask color").evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, "#ffcc00");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await opacity.evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, "0.5");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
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
  expect(maskStyle.fill).toBe("rgb(255, 204, 0)");
  expect(maskStyle.fillOpacity).toBe("0.5");
  expect(maskStyle.stroke).toBe("rgb(0, 0, 0)");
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
  await expect(editor.getByText(/1 mask/)).toBeVisible();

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
  ).toHaveAttribute("transform", /rotate\(/);

  await editor.getByRole("button", { name: "Delete selected" }).click();
  await expect(editor.getByText(/0 masks/)).toBeVisible();

  await editor.getByTestId("occlusion-surface").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Control+z");
  await expect(editor.getByText(/1 mask/)).toBeVisible();

  await editor.getByLabel("Header").fill("Cell");
  await notes.getByRole("button", { name: "Save", exact: true }).click();

  await expect(preview.getByTestId("occlusion-card").first()).toBeVisible();
  await expect(preview.getByText("Cell").first()).toBeVisible();
  await expect(preview.locator('[data-hidden="true"]')).toHaveCount(1);

  const previewImages = preview.locator("img[data-media-id]");
  await expect(previewImages).toHaveCount(2);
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
    expect(previewMask.x).toBeGreaterThanOrEqual(previewImageBox.x - 1);
    expect(previewMask.y).toBeGreaterThanOrEqual(previewImageBox.y - 1);
    expect(previewMask.x + previewMask.w).toBeLessThanOrEqual(
      previewImageBox.x + previewImageBox.width + 1,
    );
    expect(previewMask.y + previewMask.h).toBeLessThanOrEqual(
      previewImageBox.y + previewImageBox.height + 1,
    );
  }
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
});
