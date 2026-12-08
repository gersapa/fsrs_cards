import { expect, test } from "./fixtures/test";

import { pasteHtml } from "./support/fields";

const DIAGRAM =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160">' +
  '<rect x="10" y="10" width="140" height="40" fill="#f5f5f5"/>' +
  '<text x="20" y="35">Fed state</text>' +
  "</svg>";

test("a pasted SVG diagram becomes media, not field markup", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  const front = notes.getByRole("textbox", { name: /front/i });
  await pasteHtml(front, `<p>Explanation</p>${DIAGRAM}`, "Fed state");

  await expect(front).toHaveAttribute(
    "data-field-value",
    /!\[diagram\]\(media:[0-9a-f-]{36}\)/,
  );
  const value = (await front.getAttribute("data-field-value")) ?? "";
  expect(value).not.toContain("<svg");

  await expect(
    notes.getByRole("img", { name: "diagram" }),
  ).toBeVisible();
});
