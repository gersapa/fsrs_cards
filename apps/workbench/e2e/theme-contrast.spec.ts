import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { openActivityPanel, selectActivity } from "./support/activity";

/**
 * Rendered text-contrast audit. WCAG AA: 4.5:1 for text and 3:1 for icons.
 *
 * The default run audits the light theme because it exercises the most
 * component states. Set AUDIT_THEMES to a comma-separated theme list to audit
 * every palette, for example:
 *   AUDIT_THEMES=dark,light,dracula,solarized-light pnpm workbench:e2e
 * Each run writes test-results/contrast-<theme>.json with the failures.
 */

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;
const THEMES = (
  process.env.AUDIT_THEMES ??
  process.env.AUDIT_THEME ??
  "light"
)
  .split(",")
  .map((theme) => theme.trim())
  .filter(Boolean);

async function seed(request: APIRequestContext): Promise<string> {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const suffix = Date.now();
  const rootName = `Contrast ${suffix}`;
  const parent = await request.post(`${API}/v1/decks`, {
    data: { name: rootName, preset_id: decks[0]!.preset_id },
  });
  expect(parent.ok()).toBeTruthy();
  const parentId = ((await parent.json()) as { deck_id: string }).deck_id;
  const child = await request.post(`${API}/v1/decks`, {
    data: { name: `${rootName}::Child`, preset_id: decks[0]!.preset_id },
  });
  expect(child.ok()).toBeTruthy();
  const childId = ((await child.json()) as { deck_id: string }).deck_id;
  for (const [deckId, tag, front] of [
    [parentId, `contrast-a-${suffix}`, `Contrast parent note ${suffix}`],
    [childId, `contrast-b-${suffix}`, `Contrast child note ${suffix}`],
  ] as const) {
    const note = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Contrast answer ${suffix}` },
        tags: [tag],
      },
    });
    expect(note.ok()).toBeTruthy();
  }
  return rootName;
}

async function scan(page: Page): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(() => {
    type Rgba = [number, number, number, number];

    function parse(value: string): Rgba | null {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) {
        return null;
      }
      const parts = match[1]!
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map((part) => Number(part));
      if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) {
        return null;
      }
      return [
        parts[0]!,
        parts[1]!,
        parts[2]!,
        parts.length > 3 ? parts[3]! : 1,
      ];
    }

    function over(top: Rgba, bottom: Rgba): Rgba {
      const alpha = top[3];
      return [
        top[0] * alpha + bottom[0] * (1 - alpha),
        top[1] * alpha + bottom[1] * (1 - alpha),
        top[2] * alpha + bottom[2] * (1 - alpha),
        1,
      ];
    }

    function luminance([r, g, b]: Rgba): number {
      const channel = (value: number) => {
        const normalized = value / 255;
        return normalized <= 0.03928
          ? normalized / 12.92
          : ((normalized + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    }

    function contrast(a: Rgba, b: Rgba): number {
      const left = luminance(a);
      const right = luminance(b);
      return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
    }

    function backgroundOf(element: Element): Rgba {
      const chain: Element[] = [];
      let node: Element | null = element;
      while (node) {
        chain.push(node);
        node = node.parentElement;
      }
      let background: Rgba = [255, 255, 255, 1];
      const html = parse(getComputedStyle(document.documentElement).backgroundColor);
      if (html && html[3] > 0) {
        background = over(html, background);
      }
      for (const item of chain.reverse()) {
        const color = parse(getComputedStyle(item).backgroundColor);
        if (color && color[3] > 0) {
          background = over(color, background);
        }
      }
      return background;
    }

    function selectorOf(element: Element): string {
      const tag = element.tagName.toLowerCase();
      const testId = element.getAttribute("data-testid");
      const className =
        typeof element.className === "string"
          ? element.className
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((name) => `.${name}`)
              .join("")
          : "";
      return `${tag}${testId ? `[data-testid="${testId}"]` : ""}${className}`;
    }

    const failures: Array<Record<string, unknown>> = [];
    const seen = new Set<string>();

    for (const element of document.querySelectorAll("*")) {
      if (
        element.closest('[aria-hidden="true"]') ||
        element.closest("[disabled]") ||
        element.closest('[aria-disabled="true"]') ||
        element.closest("option")
      ) {
        continue;
      }
      const tag = element.tagName;
      if (["SCRIPT", "STYLE", "HEAD", "META", "LINK", "TITLE"].includes(tag)) {
        continue;
      }
      const style = getComputedStyle(element);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        Number(style.opacity) === 0 ||
        element.getClientRects().length === 0
      ) {
        continue;
      }

      let text = "";
      let colorValue = style.color;
      if (
        element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement
      ) {
        if (
          element instanceof HTMLInputElement &&
          ["checkbox", "radio", "range", "file", "button", "submit", "reset"].includes(
            element.type,
          )
        ) {
          continue;
        }
        text = element.value || element.placeholder;
        if (!text) {
          continue;
        }
        if (element.placeholder && !element.value) {
          colorValue = getComputedStyle(element, "::placeholder").color;
        }
      } else if (element instanceof HTMLSelectElement) {
        text = element.value;
        if (!text) {
          continue;
        }
      } else {
        const direct = Array.from(element.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? "")
          .join(" ")
          .trim();
        if (!direct) {
          continue;
        }
        text = direct;
      }

      const foreground = parse(colorValue);
      if (!foreground) {
        continue;
      }
      const background = backgroundOf(element);
      const effective =
        foreground[3] < 1
          ? over(foreground, background)
          : ([foreground[0], foreground[1], foreground[2], 1] as Rgba);
      const ratio = contrast(effective, background);
      const fontSize = Number.parseFloat(style.fontSize);
      const bold = Number.parseInt(style.fontWeight, 10) >= 700;
      const large = fontSize >= 24 || (bold && fontSize >= 18.66);
      const threshold = large ? 3 : 4.5;
      if (ratio + 0.01 >= threshold) {
        continue;
      }
      const key = `${text}|${colorValue}|${Math.round(ratio * 100)}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      failures.push({
        selector: selectorOf(element),
        text: text.slice(0, 70),
        color: colorValue,
        background: `rgba(${background.map((value) => Math.round(value)).join(", ")})`,
        ratio: Math.round(ratio * 100) / 100,
        fontSize,
        threshold,
      });
    }

    return failures.sort((left, right) => Number(left.ratio) - Number(right.ratio));
  });
}

async function applyTheme(page: Page, theme: string): Promise<void> {
  await page.goto("/");
  await page.evaluate((value) => {
    window.localStorage.setItem("fsrs-cards.theme.v1", value);
  }, theme);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme === "system" ? /.*/ : theme);
}

async function openPanel(page: Page, command: string): Promise<void> {
  await page.keyboard.press("Control+K");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByPlaceholder("Type a command…").fill(command);
  await palette.getByPlaceholder("Type a command…").press("Enter");
  await expect(palette).toBeHidden();
}

async function auditTheme(
  page: Page,
  theme: string,
  deckName: string,
): Promise<Array<Record<string, unknown>>> {
  page.setDefaultTimeout(10_000);
  await applyTheme(page, theme);
  const collected: Array<Record<string, unknown>> = [];
  const capture = async (view: string) => {
    await page.waitForTimeout(350);
    const failures = await scan(page);
    for (const failure of failures) {
      collected.push({ view, ...failure });
    }
  };

  await capture("shell");
  await openPanel(page, "Open Welcome panel");
  await capture("welcome");
  for (const activity of [
    "Browse",
    "Decks",
    "Review",
    "Statistics",
    "Graphics statistics",
    "Planner",
    "Note types",
  ]) {
    await selectActivity(page, activity);
    await capture(`sidebar-${activity}`);
  }

  await openActivityPanel(page, "Browse", "Browse");
  await expect(page.getByTestId("browse-panel")).toBeVisible();
  const search = page.getByTestId("browse-panel").getByLabel("Search cards");
  await search.fill(`deck:${deckName}`);
  await search.press("Enter");
  await page.waitForTimeout(500);
  await capture("browse");

  const firstRow = page.getByTestId("browse-panel").locator("tbody tr").first();
  if ((await firstRow.count()) > 0) {
    await firstRow.click({ button: "right" });
    await capture("browse-row-menu");
    const cardInfo = page.getByRole("menuitem", { name: "Card info", exact: true });
    if ((await cardInfo.count()) > 0 && (await cardInfo.isEnabled())) {
      await cardInfo.click();
      await capture("browse-card-info");
      await page
        .getByRole("dialog", { name: "Card info" })
        .getByRole("button", { name: /^Close/ })
        .first()
        .click();
    } else {
      await page.keyboard.press("Escape");
    }
    await firstRow.click({ button: "right" });
    const related = page.getByRole("menuitem", { name: "Find related notes" });
    if ((await related.count()) > 0 && (await related.isEnabled())) {
      await related.click();
      await capture("related-notes");
    } else {
      await page.keyboard.press("Escape");
    }
  }

  await openPanel(page, "Open Settings panel");
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await capture("settings");

  await openPanel(page, "Open Review panel");
  await expect(page.getByTestId("review-panel")).toBeVisible();
  await capture("review");
  const reviewActions = page
    .getByTestId("review-panel")
    .getByRole("button", { name: "Card actions", exact: true });
  if ((await reviewActions.count()) > 0) {
    await reviewActions.click();
    await capture("review-card-actions");
    const cardInfo = page.getByRole("button", { name: "Card info", exact: true });
    if ((await cardInfo.count()) > 0 && (await cardInfo.isEnabled())) {
      await cardInfo.click();
      await capture("review-card-info");
      await page
        .getByRole("dialog", { name: "Card info" })
        .getByRole("button", { name: /^Close/ })
        .first()
        .click();
    } else {
      await page.keyboard.press("Escape");
    }
    await reviewActions.click();
    const reschedule = page.getByRole("button", { name: /^Reschedule/ });
    if ((await reschedule.count()) > 0 && (await reschedule.isEnabled())) {
      await reschedule.click();
      await capture("review-reschedule");
      await page
        .getByRole("button", { name: "Close reschedule dialog" })
        .click();
    } else {
      await page.keyboard.press("Escape");
    }
  }

  await openPanel(page, "Add Notes panel");
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await capture("notes");

  await openPanel(page, "Open Statistics panel");
  await capture("statistics");

  await openPanel(page, "Open Graphics Statistics panel");
  await capture("graphics");

  await openPanel(page, "Open Planner panel");
  await capture("planner");

  await openPanel(page, "Open Note Types panel");
  await capture("note-types");

  await openPanel(page, "Open Import / Export panel");
  await capture("transfer");

  await openPanel(page, "Open Session History panel");
  await capture("history");

  await openPanel(page, "Open Weighted Review panel");
  await capture("weighted");

  await openPanel(page, "Open Start Session panel");
  await capture("start-session");

  await openPanel(page, "Open Quick Search panel");
  await capture("quick-search");

  const addNote = page.getByTestId("add-note-shortcut");
  if ((await addNote.count()) > 0) {
    await addNote.click();
    await capture("fast-add-dialog");
    await page.keyboard.press("Escape");
  }

  await openPanel(page, "Toggle secondary sidebar");
  await capture("assistant-sidebar");
  const inbox = page.getByRole("button", { name: "AI Inbox" });
  if ((await inbox.count()) > 0) {
    await inbox.click();
    await capture("assistant-inbox");
  }
  await openPanel(page, "Toggle secondary sidebar");

  await selectActivity(page, "Decks");
  const defaultDeck = page
    .getByTestId("contextual-sidebar")
    .locator('[data-deck-name="Default"]')
    .first();
  if ((await defaultDeck.count()) > 0) {
    await defaultDeck.click({ button: "right" });
    const summary = page.getByRole("menuitem", { name: "Open deck summary" });
    if ((await summary.count()) > 0 && (await summary.isEnabled())) {
      await summary.click();
      await capture("deck-summary");
    } else {
      await page.keyboard.press("Escape");
    }
    await defaultDeck.click({ button: "right" });
    const options = page.getByRole("menuitem", { name: "Options", exact: true });
    if ((await options.count()) > 0 && (await options.isEnabled())) {
      await options.click();
      await capture("deck-options");
    } else {
      await page.keyboard.press("Escape");
    }
  }

  await page.keyboard.press("Control+K");
  await capture("command-palette");
  await page.keyboard.press("Escape");
  return collected;
}

test("contrast audit", async ({ page, request }) => {
  test.setTimeout(THEMES.length * 45_000 + 60_000);
  const deckName = await seed(request);
  const outputDir = join(process.cwd(), "test-results");
  mkdirSync(outputDir, { recursive: true });
  let total = 0;

  for (const theme of THEMES) {
    const collected = await auditTheme(page, theme, deckName);
    total += collected.length;
    writeFileSync(
      join(outputDir, `contrast-${theme}.json`),
      JSON.stringify(collected, null, 2),
    );

    const counts = new Map<string, number>();
    for (const failure of collected) {
      const key = `${failure.color} on ${failure.background}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    console.log(`CONTRAST ${theme} ${collected.length}`);
    for (const [key, count] of [...counts.entries()].sort(
      (left, right) => right[1] - left[1],
    )) {
      console.log(`${count}\t${key}`);
    }
  }
  expect(total).toBe(0);
});
