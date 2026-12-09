import type { Page } from "@playwright/test";

/**
 * Dispatch the global Ctrl/Cmd+L chord at the window.
 *
 * Chromium may keep the real chord for the address bar, so the browser E2E
 * exercises the workbench handler deterministically; the desktop webview is
 * checked manually.
 */
export async function pressStartReview(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "l",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}
