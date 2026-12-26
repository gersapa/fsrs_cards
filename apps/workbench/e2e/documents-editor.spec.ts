import { expect, test } from "./fixtures/test";

import { selectActivity } from "./support/activity";
import {
  expectFieldValue,
  pasteHtml,
  selectFieldRange,
} from "./support/fields";
import { imagePayload, PNG_1X1 } from "./support/media";

const DIAGRAM =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160">' +
  '<rect x="10" y="10" width="140" height="40" fill="#f5f5f5"/>' +
  '<text x="20" y="35">Fed state</text>' +
  "</svg>";

async function openDocumentEditor(
  page: import("./fixtures/test").Page,
  documentId: string,
) {
  await page.goto("/");
  await selectActivity(page, "Documents");
  await page.getByTestId(`document-item-${documentId}`).click();
  await expect(page.getByTestId("document-preview")).toBeVisible();
  await page.getByTestId("document-preview-toggle").click();
  const editor = page.getByTestId("document-editor");
  await expect(editor).toBeVisible();
  return editor;
}

test("the document editor selects all, undoes, redoes, and formats", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Editor shortcuts ${Date.now()}`,
      body: "",
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };
  const editor = await openDocumentEditor(page, document.document_id);
  const body = editor.getByRole("textbox", { name: "body", exact: true });

  await body.click();
  await page.keyboard.type("alpha beta");
  await expectFieldValue(body, "alpha beta");

  await body.press("Control+a");
  const selection = await body.evaluate((element) => {
    const view = (
      element as HTMLElement & {
        __cmView?: {
          state: {
            doc: { length: number };
            selection: { main: { from: number; to: number } };
          };
        };
      }
    ).__cmView;
    return {
      from: view?.state.selection.main.from ?? -1,
      to: view?.state.selection.main.to ?? -1,
      length: view?.state.doc.length ?? -1,
    };
  });
  expect(selection).toEqual({ from: 0, to: 10, length: 10 });

  await page.keyboard.type("gamma");
  await expectFieldValue(body, "gamma");

  await body.press("Control+z");
  await expectFieldValue(body, "alpha beta");
  await body.press("Control+y");
  await expectFieldValue(body, "gamma");
  await body.press("Control+z");
  await expectFieldValue(body, "alpha beta");

  await body.press("Control+a");
  await editor.getByRole("button", { name: "Bold", exact: true }).click();
  await expectFieldValue(body, "**alpha beta**");
  await expect(
    editor.getByRole("button", { name: "Superscript", exact: true }),
  ).toBeEnabled();
  await expect(
    editor.getByRole("button", { name: "Subscript", exact: true }),
  ).toBeEnabled();

  // Toolbar edits share the keyboard undo stack and return focus to the field.
  await page.keyboard.press("Control+z");
  await expectFieldValue(body, "alpha beta");
  await expect(editor.getByTestId("document-redo")).toBeEnabled();
  await editor.getByTestId("document-redo").click();
  await expectFieldValue(body, "**alpha beta**");
});

test("a pasted SVG diagram uploads from the document editor", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Diagram document ${Date.now()}`,
      body: "",
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };
  const editor = await openDocumentEditor(page, document.document_id);
  const body = editor.getByRole("textbox", { name: "body", exact: true });

  await pasteHtml(body, `<p>Explanation</p>${DIAGRAM}`, "Fed state");

  await expect(body).toHaveAttribute(
    "data-field-value",
    /!\[diagram\]\(media:[0-9a-f-]{36}\)/,
  );
  const value = (await body.getAttribute("data-field-value")) ?? "";
  expect(value).not.toContain("<svg");
  const mediaId = /media:([0-9a-f-]{36})/.exec(value)?.[1];
  expect(mediaId).toBeTruthy();

  await page.getByTestId("document-save").click();
  await expect(page.getByTestId("document-save")).toBeDisabled();
  const saved = (await (
    await request.get(`/v1/documents/${document.document_id}`)
  ).json()) as { body: string };
  expect(saved.body).toContain(`![diagram](media:${mediaId})`);

  await page.getByTestId("document-preview-toggle").click();
  const preview = page.getByTestId("document-preview");
  await expect(preview.locator(`img[data-media-id="${mediaId}"]`)).toBeVisible();
});

test("pressing E in a document preview opens the editor focused on the body", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Preview shortcut ${Date.now()}`,
      body: "Read first",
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
  await expect(page.getByTestId("document-preview")).toBeVisible();

  // Focus still sits on the sidebar row that opened the preview.
  await page.keyboard.press("e");
  await expect(page.getByTestId("document-preview")).toHaveCount(0);
  const editor = page.getByTestId("document-editor");
  await expect(editor).toBeVisible();
  const body = editor.getByRole("textbox", { name: "body", exact: true });
  await expect(body).toBeFocused();

  // In edit mode E is ordinary text, not the preview shortcut.
  await page.keyboard.type("e");
  await expectFieldValue(body, "Read firste");
  await expect(editor).toBeVisible();

  // Modified shortcuts keep the key for themselves.
  await page.getByTestId("document-preview-toggle").click();
  await expect(page.getByTestId("document-preview")).toBeVisible();
  await page.keyboard.press("Shift+e");
  await expect(page.getByTestId("document-preview")).toBeVisible();
});

test("Ctrl+W and Escape in the document editor return to Preview", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Editor close shortcut ${Date.now()}`,
      body: "Read first",
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };
  const editor = await openDocumentEditor(page, document.document_id);
  const body = editor.getByRole("textbox", { name: "body", exact: true });

  // Draft edits stay in the panel when the editor returns to Preview.
  await body.click();
  await body.press("Control+End");
  await page.keyboard.type("!");
  await expectFieldValue(body, "Read first!");

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("document-editor")).toHaveCount(0);
  const preview = page.getByTestId("document-preview");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("Read first!");
  await expect(page.getByTestId("document-dirty")).toBeVisible();

  // E reopens the editor with the body focused; Ctrl+W returns to Preview.
  await page.keyboard.press("e");
  await expect(page.getByTestId("document-editor")).toBeVisible();
  await expect(body).toBeFocused();
  await page.keyboard.press("Control+w");
  await expect(page.getByTestId("document-editor")).toHaveCount(0);
  await expect(page.getByTestId("document-preview")).toBeVisible();

  // An open dialog consumes Escape first; the next Escape returns to Preview.
  await page.getByTestId("document-preview-toggle").click();
  await expect(page.getByTestId("document-editor")).toBeVisible();
  await page.getByTestId("document-delete").click();
  const deleteDialog = page.getByTestId("document-delete-dialog");
  await expect(deleteDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(deleteDialog).toHaveCount(0);
  await expect(page.getByTestId("document-editor")).toBeVisible();
  await body.click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("document-preview")).toBeVisible();
});

test("the document editor inserts and links library media", async ({
  page,
  request,
}) => {
  const token = `doc-media-${Date.now()}`;
  const uploaded = await request.post("/v1/media", {
    multipart: {
      file: imagePayload(`${token}.png`, "image/png", PNG_1X1),
    },
  });
  expect(uploaded.status()).toBe(201);
  const mediaId = ((await uploaded.json()) as { media_id: string }).media_id;

  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Media document ${Date.now()}`,
      body: "Start end\n",
      context: "",
      summary: "",
      source: "",
    },
  });
  expect(created.ok()).toBeTruthy();
  const document = (await created.json()) as { document_id: string };
  const editor = await openDocumentEditor(page, document.document_id);
  const body = editor.getByRole("textbox", { name: "body", exact: true });

  async function pickMedia(
    dialogLabel: string,
    actionLabel: string,
  ): Promise<void> {
    const picker = page.getByRole("dialog", { name: dialogLabel });
    await expect(picker).toBeVisible();
    const settled = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/v1/media" && url.searchParams.get("q") === token
      );
    });
    await picker.getByLabel("Search media").fill(token);
    await settled;
    const tile = picker.getByTestId(`media-picker-item-${mediaId}`);
    await expect(tile).toBeVisible();
    const action = picker.getByRole("button", {
      name: actionLabel,
      exact: true,
    });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await tile.click();
        await expect(action).toBeEnabled({ timeout: 2_000 });
        break;
      } catch (error) {
        if (attempt === 2) {
          throw error;
        }
      }
    }
    await action.click();
    await expect(picker).toHaveCount(0);
  }

  await body.click();
  await body.press("Control+End");
  await editor.getByRole("button", { name: "Insert media" }).click();
  await expect(page.getByTestId("document-media-menu")).toBeVisible();
  await page.getByTestId("document-insert-from-library").click();
  await pickMedia("Insert media from library", "Insert");
  await expectFieldValue(
    body,
    new RegExp(`Start end\\n!\\[[^\\]]*\\]\\(media:${mediaId}\\)$`),
  );

  await selectFieldRange(body, 0, 5);
  await editor.getByRole("button", { name: "Link selection to media" }).click();
  await pickMedia("Link to media", "Link");
  await expectFieldValue(
    body,
    new RegExp(`^\\[Start\\]\\(media:${mediaId}\\) end\\n!\\[[^\\]]*\\]\\(media:${mediaId}\\)$`),
  );

  await page.getByTestId("document-save").click();
  await expect(page.getByTestId("document-save")).toBeDisabled();
  const saved = (await (
    await request.get(`/v1/documents/${document.document_id}`)
  ).json()) as { body: string };
  expect(saved.body).toBe(
    `[Start](media:${mediaId}) end\n![${token}](media:${mediaId})`,
  );
});

test("comments open in a floating window and auto-save", async ({
  page,
  request,
}) => {
  const created = await request.post(`/v1/documents`, {
    data: {
      title: `Floating comments ${Date.now()}`,
      body: "Read first",
      context: "",
      summary: "",
      comments: "",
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

  await preview.getByText("Read first", { exact: true }).click({
    button: "right",
  });
  await page.getByTestId("document-open-comments").click();
  const commentsWindow = page.getByTestId("document-comments-window");
  await expect(commentsWindow).toBeVisible();
  await expect(
    page.getByTestId("document-comments-toggle"),
  ).toHaveAttribute("aria-pressed", "true");

  const editor = commentsWindow.getByRole("textbox", {
    name: "comments",
    exact: true,
  });
  await editor.click();
  await page.keyboard.type("Check the 4:30 breath study.");
  await expect
    .poll(
      async () => {
        const response = await request.get(
          `/v1/documents/${document.document_id}`,
        );
        return ((await response.json()) as { comments: string }).comments;
      },
      { timeout: 5_000 },
    )
    .toBe("Check the 4:30 breath study.");

  // The window is non-modal: the article stays visible and interactive.
  await expect(preview).toBeVisible();
  await expect(commentsWindow.getByRole("separator")).toBeVisible();

  // Closing the window flushes a just-typed edit and the toolbar reopens it.
  await editor.click();
  await page.keyboard.type(" Close flush.");
  await page.getByTestId("document-comments-toggle").click();
  await expect(commentsWindow).toHaveCount(0);
  await expect
    .poll(
      async () => {
        const response = await request.get(
          `/v1/documents/${document.document_id}`,
        );
        return ((await response.json()) as { comments: string }).comments;
      },
      { timeout: 5_000 },
    )
    .toBe("Check the 4:30 breath study. Close flush.");

  await page.getByTestId("document-comments-toggle").click();
  await expect(commentsWindow).toBeVisible();
  await expectFieldValue(editor, "Check the 4:30 breath study. Close flush.");

  // Details shows Comments after Summary in edit mode.
  await page.getByTestId("document-preview-toggle").click();
  const editPane = page.getByTestId("document-editor");
  await expect(editPane).toBeVisible();
  await expect(commentsWindow).toHaveCount(0);
  await page.getByTestId("document-details-toggle").click();
  const details = page.getByTestId("document-details");
  const summaryField = details.getByRole("textbox", {
    name: "summary",
    exact: true,
  });
  const commentsField = details.getByRole("textbox", {
    name: "comments",
    exact: true,
  });
  await expect(commentsField).toBeVisible();
  await expectFieldValue(commentsField, "Check the 4:30 breath study. Close flush.");
  const summaryBox = await summaryField.boundingBox();
  const commentsBox = await commentsField.boundingBox();
  expect(summaryBox).not.toBeNull();
  expect(commentsBox).not.toBeNull();
  expect(commentsBox!.y).toBeGreaterThan(summaryBox!.y);
});
