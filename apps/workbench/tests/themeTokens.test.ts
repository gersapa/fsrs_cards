import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * Presentation-token contrast guard.
 *
 * Every theme must keep its text readable on the surfaces it actually uses.
 * The thresholds follow WCAG AA: 4.5:1 for normal text and 3:1 for icons and
 * other non-text controls. Component-level contrast is covered by the
 * Playwright theme audit; this test protects the token layer itself.
 */

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Block {
  selector: string;
  declarations: Record<string, string>;
}

interface TokenPair {
  foreground: string;
  backgrounds: string[];
  threshold: number;
}

const CSS = readFileSync(
  new URL("../src/styles/tokens.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

function parseBlocks(): Block[] {
  const blocks: Block[] = [];
  const blockPattern = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of CSS.matchAll(blockPattern)) {
    const selector = match[1]!.trim().replace(/\s+/g, " ");
    const declarations: Record<string, string> = {};
    for (const declaration of match[2]!.matchAll(
      /(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g,
    )) {
      declarations[declaration[1]!] = declaration[2]!.trim();
    }
    blocks.push({ selector, declarations });
  }
  return blocks;
}

function buildThemes(): Map<string, Record<string, string>> {
  const blocks = parseBlocks();
  const base: Record<string, string> = {};
  const themes = new Map<string, Record<string, string>>();
  for (const block of blocks) {
    if (block.selector.startsWith(":root")) {
      Object.assign(base, block.declarations);
    }
  }
  for (const block of blocks) {
    for (const match of block.selector.matchAll(/data-theme="([^"]+)"/g)) {
      const id = match[1]!;
      const current = themes.get(id) ?? { ...base };
      Object.assign(current, block.declarations);
      themes.set(id, current);
    }
  }
  return themes;
}

function resolve(
  name: string,
  theme: Record<string, string>,
  seen = new Set<string>(),
): string | null {
  if (seen.has(name)) {
    return null;
  }
  seen.add(name);
  const value = theme[name];
  if (!value) {
    return null;
  }
  const reference = /^var\((--[a-zA-Z0-9-]+)\)$/.exec(value);
  return reference ? resolve(reference[1]!, theme, seen) : value;
}

function parseColor(value: string | null): Rgb | null {
  if (!value) {
    return null;
  }
  if (value.startsWith("#")) {
    const hex =
      value.length === 4
        ? value
            .slice(1)
            .split("")
            .map((character) => `${character}${character}`)
            .join("")
        : value.slice(1);
    if (!/^[0-9a-f]{6}$/i.test(hex)) {
      return null;
    }
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
    };
  }
  const match = /^rgb\(([^)]+)\)$/.exec(value);
  if (!match) {
    return null;
  }
  const parts = match[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) {
    return null;
  }
  return { r: parts[0]!, g: parts[1]!, b: parts[2]! };
}

function luminance(color: Rgb): number {
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(color.r) +
    0.7152 * channel(color.g) +
    0.0722 * channel(color.b)
  );
}

function contrast(left: Rgb, right: Rgb): number {
  const first = luminance(left);
  const second = luminance(right);
  return (
    (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
  );
}

const TOKEN_PAIRS: TokenPair[] = [
  {
    foreground: "text-primary",
    backgrounds: [
      "surface-0",
      "surface-1",
      "surface-2",
      "surface-3",
      "sidebar-bg",
      "accent-soft",
    ],
    threshold: 4.5,
  },
  {
    foreground: "text-secondary",
    backgrounds: [
      "surface-0",
      "surface-1",
      "surface-2",
      "surface-3",
      "sidebar-bg",
      "title-bar-bg",
      "accent-soft",
    ],
    threshold: 4.5,
  },
  {
    foreground: "text-muted",
    backgrounds: [
      "surface-0",
      "surface-1",
      "surface-2",
      "surface-3",
      "sidebar-bg",
      "title-bar-bg",
      "accent-soft",
    ],
    threshold: 4.5,
  },
  {
    foreground: "accent-text",
    backgrounds: ["surface-0", "surface-1", "surface-2", "surface-3"],
    threshold: 4.5,
  },
  {
    foreground: "danger",
    backgrounds: ["surface-0", "surface-1", "surface-2"],
    threshold: 4.5,
  },
  {
    foreground: "success",
    backgrounds: ["surface-0", "surface-1", "surface-2"],
    threshold: 4.5,
  },
  {
    foreground: "warning",
    backgrounds: ["surface-0", "surface-1", "surface-2"],
    threshold: 4.5,
  },
  {
    foreground: "state-new",
    backgrounds: ["surface-0", "surface-1", "sidebar-bg"],
    threshold: 4.5,
  },
  {
    foreground: "state-learning",
    backgrounds: ["surface-0", "surface-1", "sidebar-bg"],
    threshold: 4.5,
  },
  {
    foreground: "state-review",
    backgrounds: ["surface-0", "surface-1", "sidebar-bg"],
    threshold: 4.5,
  },
  {
    foreground: "state-relearning",
    backgrounds: ["surface-0", "surface-1", "sidebar-bg"],
    threshold: 4.5,
  },
  {
    foreground: "state-due",
    backgrounds: ["surface-0", "surface-1", "sidebar-bg"],
    threshold: 4.5,
  },
  {
    foreground: "on-accent",
    backgrounds: ["accent", "accent-hover"],
    threshold: 4.5,
  },
  {
    foreground: "status-text",
    backgrounds: ["status-bg", "accent", "accent-hover"],
    threshold: 4.5,
  },
  {
    foreground: "activity-bar-fg",
    backgrounds: ["activity-bar-bg"],
    threshold: 4.5,
  },
  {
    foreground: "activity-bar-fg-hover",
    backgrounds: ["activity-bar-bg"],
    threshold: 4.5,
  },
  {
    foreground: "activity-bar-accent",
    backgrounds: ["activity-bar-bg"],
    threshold: 3,
  },
];

const THEMES = buildThemes();

describe("theme token contrast", () => {
  it("keeps the token stylesheet structurally clean", () => {
    // A bad bulk edit once interleaved selector fragments into the file while
    // every theme still parsed. Guard the selector lines and block braces.
    const lines = CSS.split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("[data-theme="));
    expect(lines.length).toBeGreaterThan(THEMES.size);
    for (const line of lines) {
      expect(line).toMatch(/^\[data-theme="[a-z0-9-]+"\](,|\s\{)$/);
    }
    expect(CSS).not.toContain("{{");
    const opened = (CSS.match(/\{/g) ?? []).length;
    const closed = (CSS.match(/\}/g) ?? []).length;
    expect(opened).toBe(closed);
    expect(opened).toBeGreaterThanOrEqual(THEMES.size);
  });

  it("defines every offered theme", () => {
    expect([...THEMES.keys()].sort()).toEqual(
      [
        "atom-one-light",
        "ayu-light",
        "ayu-mirage",
        "blue-topaz",
        "cherry-blossom",
        "catppuccin-frappe",
        "catppuccin-latte",
        "catppuccin-macchiato",
        "catppuccin-mocha",
        "dark",
        "dracula",
        "emerald-grove",
        "everforest-dark",
        "everforest-light",
        "github-dark",
        "github-light",
        "gruvbox-dark",
        "gruvbox-light",
        "kanagawa",
        "lavender-mist",
        "light",
        "material-lighter",
        "midnight-ocean",
        "mint-meadow",
        "monokai",
        "night-owl",
        "nord",
        "nord-light",
        "one-dark",
        "peach-sunrise",
        "quiet-light",
        "rose-pine",
        "rose-pine-dawn",
        "rose-pine-moon",
        "royal-violet",
        "sakura-night",
        "sky-breeze",
        "solarized-dark",
        "solarized-light",
        "sunset-ember",
        "things",
        "tokyo-night",
      ].sort(),
    );
  });

  for (const [themeId, theme] of THEMES) {
    it(`${themeId} keeps text readable on its surfaces`, () => {
      const failures: string[] = [];
      for (const pair of TOKEN_PAIRS) {
        const foregroundValue = resolve(`--${pair.foreground}`, theme);
        const foreground = parseColor(foregroundValue);
        if (!foreground) {
          failures.push(`${pair.foreground} is missing or not a color`);
          continue;
        }
        for (const backgroundName of pair.backgrounds) {
          const backgroundValue = resolve(`--${backgroundName}`, theme);
          const background = parseColor(backgroundValue);
          if (!background) {
            failures.push(`${backgroundName} is missing or not a color`);
            continue;
          }
          const ratio = contrast(foreground, background);
          if (ratio + 0.001 < pair.threshold) {
            failures.push(
              `${pair.foreground} on ${backgroundName}: ${ratio.toFixed(2)} < ${pair.threshold}`,
            );
          }
        }
      }
      expect(failures).toEqual([]);
    });

    it(`${themeId} keeps primary, secondary, and muted text ordered`, () => {
      const primary = parseColor(resolve("--text-primary", theme))!;
      const secondary = parseColor(resolve("--text-secondary", theme))!;
      const muted = parseColor(resolve("--text-muted", theme))!;
      const surface = parseColor(resolve("--surface-0", theme))!;
      const dark = luminance(surface) < 0.2;
      const values = [primary, secondary, muted].map(luminance);
      if (dark) {
        expect(values[0]).toBeGreaterThan(values[1]!);
        expect(values[1]).toBeGreaterThan(values[2]!);
      } else {
        expect(values[0]).toBeLessThan(values[1]!);
        expect(values[1]).toBeLessThan(values[2]!);
      }
    });
  }
});
