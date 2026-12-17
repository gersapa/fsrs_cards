import { expect, test, type Page } from "./fixtures/test";

import { runCommand } from "./support/commands";

function cardScale(page: Page) {
  return page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--card-font-scale")
      .trim(),
  );
}

test("the Appearance card text size scales the preview and persists", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  const front = `Font scale ${Date.now()}`;
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Answer");
  const frontText = preview.getByText(front).first();
  const baseSize = await frontText.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );

  await runCommand(page, "Split pane horizontally");
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  const settings = page.getByTestId("settings-panel");
  await expect(settings).toBeVisible();
  const slider = settings.getByTestId("card-font-scale");
  await expect(slider).toBeVisible();

  await slider.evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 200);
  await expect.poll(() => cardScale(page)).toBe("2");
  await expect
    .poll(async () =>
      frontText.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).fontSize),
      ),
    )
    .toBeCloseTo(baseSize * 2, 1);
  await expect(settings.getByText("200%", { exact: true })).toBeVisible();

  await settings.getByRole("button", { name: "Reset to 100%" }).click();
  await expect.poll(() => cardScale(page)).toBe("1");

  // Shortcuts work with the Notes pane active.
  await preview.getByText(front).first().click();
  await page.keyboard.press("Control+=");
  await expect.poll(() => cardScale(page)).toBe("1.05");
  await notes.evaluate((element) => {
    element.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -100,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect.poll(() => cardScale(page)).toBe("1.1");
  await page.keyboard.press("Control+0");
  await expect.poll(() => cardScale(page)).toBe("1");

  // The choice is stored in the active profile and survives a reload.
  await slider.evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, 150);
  await expect.poll(() => cardScale(page)).toBe("1.5");
  await page.reload();
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  await expect.poll(() => cardScale(page)).toBe("1.5");
});
