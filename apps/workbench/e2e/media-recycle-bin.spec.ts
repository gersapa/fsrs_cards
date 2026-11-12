import { expect, test } from "@playwright/test";
import type { APIRequestContext, Locator, Page } from "@playwright/test";

import {
  imagePayload,
  pngWithMarker,
} from "./support/media";

async function openMediaPanel(page: Page) {
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette
    .getByPlaceholder("Type a command…")
    .fill("Open Media Library panel");
  await palette.getByPlaceholder("Type a command…").press("Enter");
  await expect(palette).toBeHidden();
  const panel = page.getByTestId("media-panel");
  await expect(panel).toBeVisible();
  return panel;
}

async function upload(
  request: APIRequestContext,
  name: string,
  mimeType: "image/png" | "image/jpeg" | "image/webp",
  marker: string,
): Promise<string> {
  const response = await request.post("/api/v1/media", {
    multipart: { file: imagePayload(name, mimeType, pngWithMarker(marker)) },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).media_id as string;
}

async function moveToBin(
  request: APIRequestContext,
  mediaId: string,
): Promise<void> {
  const response = await request.delete(`/api/v1/media/${mediaId}`);
  expect(response.status()).toBe(204);
}

async function createNoteWithMedia(
  request: APIRequestContext,
  mediaId: string,
): Promise<void> {
  const decks = await (await request.get("/api/v1/decks")).json();
  const created = await request.post("/api/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: decks[0].deck_id,
      fields: {
        front: "Recycled image reference",
        back: `![image](media:${mediaId})`,
      },
    },
  });
  expect(created.status()).toBe(201);
}

async function enterBin(page: Page, panel: Locator) {
  await panel.getByTestId("media-view-recycle-bin").click();
  await expect(panel.getByTestId("media-view-recycle-bin")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(panel.getByTestId("media-bin-empty")).toBeVisible();
  await page.waitForTimeout(250);
}

test("deleting moves an image to the Recycle Bin and restore returns it", async ({
  page,
  request,
}) => {
  const token = `bin-restore-${Date.now()}`;
  const mediaId = await upload(
    request,
    `${token}.png`,
    "image/png",
    `restore-${token}`,
  );

  await page.goto("/");
  const panel = await openMediaPanel(page);
  await panel.getByLabel("Search media names and tags").fill(token);
  await panel.getByLabel("Search media names and tags").press("Enter");
  const row = panel.getByTestId(`media-row-${mediaId}`);
  await expect(row).toBeVisible();

  await panel.getByTestId(`media-delete-${mediaId}`).click();
  await page.getByTestId("media-delete-confirm").click();
  await expect(row).toHaveCount(0);

  await panel.getByTestId("media-view-recycle-bin").click();
  await panel.getByLabel("Search media names and tags").fill(token);
  await panel.getByLabel("Search media names and tags").press("Enter");
  await expect(panel.getByTestId(`media-row-${mediaId}`)).toBeVisible();
  await expect(panel.locator("footer")).toContainText("in Recycle Bin");

  await panel.getByTestId(`media-restore-${mediaId}`).click();
  await expect(panel.getByTestId(`media-row-${mediaId}`)).toHaveCount(0);

  await panel.getByTestId("media-view-library").click();
  await expect(panel.getByLabel("Search media names and tags")).toHaveValue("");
  await panel.getByLabel("Search media names and tags").fill(token);
  await panel.getByLabel("Search media names and tags").press("Enter");
  await expect(panel.getByTestId(`media-row-${mediaId}`)).toBeVisible();
});

test("a bin image referenced by a note is kept instead of purged", async ({
  page,
  request,
}) => {
  const token = `bin-in-use-${Date.now()}`;
  const mediaId = await upload(
    request,
    `${token}.png`,
    "image/png",
    `in-use-${token}`,
  );
  await moveToBin(request, mediaId);
  await createNoteWithMedia(request, mediaId);

  await page.goto("/");
  const panel = await openMediaPanel(page);
  await enterBin(page, panel);
  await panel.getByLabel("Search media names and tags").fill(token);
  await panel.getByLabel("Search media names and tags").press("Enter");
  const row = panel.getByTestId(`media-row-${mediaId}`);
  await expect(row).toBeVisible();
  await expect(row).toContainText("1 note");

  await panel.getByLabel(`Select ${token}.png`).check();
  await expect(panel.getByTestId("media-bin-purge")).toBeDisabled();
  await panel.getByTestId(`media-restore-${mediaId}`).click();
  await expect(panel.getByTestId(`media-row-${mediaId}`)).toHaveCount(0);
  expect((await request.get(`/api/v1/media/${mediaId}`)).status()).toBe(200);
});

test("permanent delete and empty bin remove content and thumbnails", async ({
  page,
  request,
}) => {
  const token = `bin-purge-${Date.now()}`;
  const first = await upload(
    request,
    `${token}-a.png`,
    "image/png",
    `purge-a-${token}`,
  );
  const second = await upload(
    request,
    `${token}-b.png`,
    "image/png",
    `purge-b-${token}`,
  );
  await moveToBin(request, first);
  await moveToBin(request, second);

  await page.goto("/");
  const panel = await openMediaPanel(page);
  await enterBin(page, panel);
  await panel.getByLabel("Search media names and tags").fill(token);
  await panel.getByLabel("Search media names and tags").press("Enter");
  await expect(panel.getByTestId(`media-row-${first}`)).toBeVisible();
  await expect(panel.getByTestId(`media-row-${second}`)).toBeVisible();

  await panel.getByLabel(`Select ${token}-a.png`).check();
  await panel.getByTestId("media-bin-purge").click();
  const purge = page.getByTestId("media-purge-dialog");
  await expect(purge).toBeVisible();
  await expect(purge).toContainText("cannot be undone");
  await page.getByTestId("media-purge-confirm").click();
  await expect(panel.getByTestId(`media-row-${first}`)).toHaveCount(0);
  expect((await request.get(`/api/v1/media/${first}/content`)).status()).toBe(
    404,
  );

  await panel.getByTestId("media-bin-empty").click();
  const empty = page.getByTestId("media-empty-dialog");
  await expect(empty).toBeVisible();
  await page.getByTestId("media-empty-confirm").click();
  await expect(panel.getByTestId("media-empty")).toBeVisible();
  expect((await request.get(`/api/v1/media/${second}/content`)).status()).toBe(
    404,
  );
});
