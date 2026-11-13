import { expect, type APIRequestContext } from "@playwright/test";


/**
 * The Browser editor open flag is an account setting shared by every spec that
 * uses the same temporary library. A spec that opens the pane must restore it,
 * or later Browse tests lose the selection bar.
 */
export async function setBrowserEditorOpen(
  request: APIRequestContext,
  editorOpen: boolean,
): Promise<void> {
  const settings = (await (
    await request.get(`/v1/settings`)
  ).json()) as { version: number };
  const response = await request.patch(`/v1/settings`, {
    data: {
      version: settings.version,
      browser: { editor_open: editorOpen },
    },
  });
  expect(response.ok()).toBeTruthy();
}
