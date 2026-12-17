import { expect, type Page } from "@playwright/test";

/** Runs a workbench command by label from the Commands palette (Ctrl/Cmd+K). */
export async function runCommand(page: Page, label: string): Promise<void> {
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  const input = palette.getByPlaceholder("Type a command…");
  await input.fill(label);
  await input.press("Enter");
  await expect(palette).toBeHidden();
}
