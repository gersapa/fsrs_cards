/**
 * Workbench color themes.
 *
 * A theme is a per-profile choice stored in this browser profile under
 * `fsrs-cards.theme.v1`. It changes only presentation tokens; nothing reaches
 * the backend, the library, or the scheduler. The palettes live in
 * `src/styles/tokens.css` under `[data-theme="..."]`, so a theme preview can
 * nest the same attribute and render with the real tokens.
 */

export const THEME_STORAGE_KEY = "fsrs-cards.theme.v1";

export type ThemeGroup =
  | "Essentials"
  | "Colorful dark"
  | "Colorful light"
  | "Popular dark"
  | "More dark"
  | "Popular light"
  | "More light";

export type ThemeTone = "system" | "dark" | "light";

export type ThemeToneFilter = "all" | "dark" | "light";

export type ThemeChoice =
  | "system"
  | "dark"
  | "light"
  | "one-dark"
  | "dracula"
  | "catppuccin-mocha"
  | "tokyo-night"
  | "nord"
  | "gruvbox-dark"
  | "rose-pine"
  | "catppuccin-macchiato"
  | "catppuccin-frappe"
  | "rose-pine-moon"
  | "everforest-dark"
  | "kanagawa"
  | "night-owl"
  | "ayu-mirage"
  | "solarized-dark"
  | "github-dark"
  | "monokai"
  | "catppuccin-latte"
  | "solarized-light"
  | "github-light"
  | "rose-pine-dawn"
  | "everforest-light"
  | "ayu-light"
  | "atom-one-light"
  | "gruvbox-light"
  | "nord-light"
  | "quiet-light"
  | "material-lighter"
  | "blue-topaz"
  | "things"
  | "midnight-ocean"
  | "emerald-grove"
  | "royal-violet"
  | "sunset-ember"
  | "sakura-night"
  | "sky-breeze"
  | "mint-meadow"
  | "lavender-mist"
  | "peach-sunrise"
  | "cherry-blossom";

export type ResolvedTheme = Exclude<ThemeChoice, "system">;

export interface ThemeOption {
  id: ThemeChoice;
  label: string;
  description: string;
  group: ThemeGroup;
}

export const THEME_GROUPS: readonly ThemeGroup[] = [
  "Essentials",
  "Colorful dark",
  "Colorful light",
  "Popular dark",
  "More dark",
  "Popular light",
  "More light",
];

export const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    id: "system",
    label: "System",
    description: "Follow the operating system's light or dark appearance.",
    group: "Essentials",
  },
  {
    id: "dark",
    label: "Default Dark",
    description: "The original FSRS Cards dark theme.",
    group: "Essentials",
  },
  {
    id: "light",
    label: "Default Light",
    description: "A clean, high-contrast light theme.",
    group: "Essentials",
  },
  {
    id: "midnight-ocean",
    label: "Midnight Ocean",
    description: "Tinted navy surfaces with an electric cyan accent.",
    group: "Colorful dark",
  },
  {
    id: "emerald-grove",
    label: "Emerald Grove",
    description: "Deep forest greens with a fresh mint accent.",
    group: "Colorful dark",
  },
  {
    id: "royal-violet",
    label: "Royal Violet",
    description: "Rich violet surfaces with a bright orchid accent.",
    group: "Colorful dark",
  },
  {
    id: "sunset-ember",
    label: "Sunset Ember",
    description: "Warm crimson shadows with a glowing amber accent.",
    group: "Colorful dark",
  },
  {
    id: "sakura-night",
    label: "Sakura Night",
    description: "Plum shadows with a vivid pink blossom accent.",
    group: "Colorful dark",
  },
  {
    id: "sky-breeze",
    label: "Sky Breeze",
    description: "Airy sky-blue surfaces with a crisp ocean accent.",
    group: "Colorful light",
  },
  {
    id: "mint-meadow",
    label: "Mint Meadow",
    description: "Soft mint surfaces with a deep emerald accent.",
    group: "Colorful light",
  },
  {
    id: "lavender-mist",
    label: "Lavender Mist",
    description: "Pale lavender surfaces with a rich violet accent.",
    group: "Colorful light",
  },
  {
    id: "peach-sunrise",
    label: "Peach Sunrise",
    description: "Warm peach surfaces with a burnt-orange accent.",
    group: "Colorful light",
  },
  {
    id: "cherry-blossom",
    label: "Cherry Blossom",
    description: "Petal-pink surfaces with a deep rose accent.",
    group: "Colorful light",
  },
  {
    id: "one-dark",
    label: "One Dark",
    description: "Atom's classic blue-gray editor palette.",
    group: "Popular dark",
  },
  {
    id: "dracula",
    label: "Dracula",
    description: "Deep purple-gray with vivid neon accents.",
    group: "Popular dark",
  },
  {
    id: "catppuccin-mocha",
    label: "Catppuccin Mocha",
    description: "Warm pastels on a deep indigo base.",
    group: "Popular dark",
  },
  {
    id: "tokyo-night",
    label: "Tokyo Night",
    description: "Neon city blues on a deep indigo night.",
    group: "Popular dark",
  },
  {
    id: "nord",
    label: "Nord",
    description: "Calm arctic blues with soft contrast.",
    group: "Popular dark",
  },
  {
    id: "gruvbox-dark",
    label: "Gruvbox Dark",
    description: "Retro warm earth tones on a dark base.",
    group: "Popular dark",
  },
  {
    id: "rose-pine",
    label: "Rosé Pine",
    description: "Muted rose, gold, and iris on a deep base.",
    group: "Popular dark",
  },
  {
    id: "catppuccin-macchiato",
    label: "Catppuccin Macchiato",
    description: "Catppuccin's mid-contrast dusk palette.",
    group: "More dark",
  },
  {
    id: "catppuccin-frappe",
    label: "Catppuccin Frappé",
    description: "Catppuccin's softest dark palette.",
    group: "More dark",
  },
  {
    id: "rose-pine-moon",
    label: "Rosé Pine Moon",
    description: "Rosé Pine's deeper, cooler night variant.",
    group: "More dark",
  },
  {
    id: "everforest-dark",
    label: "Everforest Dark",
    description: "Forest greens on a soft charcoal base.",
    group: "More dark",
  },
  {
    id: "kanagawa",
    label: "Kanagawa",
    description: "Hokusai-inspired ink, sand, and wave blues.",
    group: "More dark",
  },
  {
    id: "night-owl",
    label: "Night Owl",
    description: "Sarah Drasner's deep navy night palette.",
    group: "More dark",
  },
  {
    id: "ayu-mirage",
    label: "Ayu Mirage",
    description: "Ayu's balanced blue-gray with warm accents.",
    group: "More dark",
  },
  {
    id: "solarized-dark",
    label: "Solarized Dark",
    description: "Schoonover's teal-dark base with balanced hues.",
    group: "More dark",
  },
  {
    id: "github-dark",
    label: "GitHub Dark",
    description: "GitHub's default dark palette.",
    group: "More dark",
  },
  {
    id: "monokai",
    label: "Monokai",
    description: "The classic high-saturation editor palette.",
    group: "More dark",
  },
  {
    id: "catppuccin-latte",
    label: "Catppuccin Latte",
    description: "Catppuccin's soft, warm light palette.",
    group: "Popular light",
  },
  {
    id: "solarized-light",
    label: "Solarized Light",
    description: "Ethan Schoonover's balanced cream and blue palette.",
    group: "Popular light",
  },
  {
    id: "github-light",
    label: "GitHub Light",
    description: "GitHub's familiar clean light palette.",
    group: "Popular light",
  },
  {
    id: "rose-pine-dawn",
    label: "Rosé Pine Dawn",
    description: "Rosé Pine's soft, warm daylight variant.",
    group: "More light",
  },
  {
    id: "everforest-light",
    label: "Everforest Light",
    description: "Forest greens on warm paper.",
    group: "More light",
  },
  {
    id: "ayu-light",
    label: "Ayu Light",
    description: "Ayu's airy light palette with warm accents.",
    group: "More light",
  },
  {
    id: "atom-one-light",
    label: "Atom One Light",
    description: "Atom's crisp neutral light theme.",
    group: "More light",
  },
  {
    id: "gruvbox-light",
    label: "Gruvbox Light",
    description: "Retro warm earth tones on a light base.",
    group: "More light",
  },
  {
    id: "nord-light",
    label: "Nord Light",
    description: "Nord's arctic blues on snow-storm surfaces.",
    group: "More light",
  },
  {
    id: "quiet-light",
    label: "Quiet Light",
    description: "VS Code's calm, low-chrome light palette.",
    group: "More light",
  },
  {
    id: "material-lighter",
    label: "Material Lighter",
    description: "Material Design's bright, clean light palette.",
    group: "More light",
  },
  {
    id: "blue-topaz",
    label: "Blue Topaz",
    description: "Obsidian's soft blue-on-paper theme.",
    group: "More light",
  },
  {
    id: "things",
    label: "Things",
    description: "Obsidian's warm, minimal Things-inspired theme.",
    group: "More light",
  },
];

const THEME_IDS = new Set<string>(THEME_OPTIONS.map((option) => option.id));

/** System follows the OS; every other theme is dark or light by its group. */
export function themeTone(option: ThemeOption): ThemeTone {
  if (option.id === "system") {
    return "system";
  }
  if (option.id === "dark") {
    return "dark";
  }
  if (option.id === "light") {
    return "light";
  }
  return option.group.toLowerCase().includes("dark") ? "dark" : "light";
}

/** The light/dark appearance of a concrete (non-system) theme id. */
export function themeAppearance(theme: ResolvedTheme): "dark" | "light" {
  const option = THEME_OPTIONS.find((entry) => entry.id === theme);
  if (!option) {
    return theme === "light" ? "light" : "dark";
  }
  return themeTone(option) === "light" ? "light" : "dark";
}

export function themeToneCount(tone: ThemeToneFilter): number {
  if (tone === "all") {
    return THEME_OPTIONS.length;
  }
  return THEME_OPTIONS.filter((option) => themeTone(option) === tone).length;
}

/** Narrows the picker by tone and by a case-insensitive text search. */
export function filterThemeOptions(
  tone: ThemeToneFilter,
  query: string,
): readonly ThemeOption[] {
  const needle = query.trim().toLowerCase();
  return THEME_OPTIONS.filter((option) => {
    if (tone !== "all" && themeTone(option) !== tone) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return [option.label, option.description, option.group].some((value) =>
      value.toLowerCase().includes(needle),
    );
  });
}

export const DEFAULT_THEME: ThemeChoice = "dark";

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return typeof value === "string" && THEME_IDS.has(value);
}

export function normalizeThemeChoice(value: unknown): ThemeChoice {
  return isThemeChoice(value) ? value : DEFAULT_THEME;
}

function storageOrNull(storage?: Storage | null): Storage | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadThemeChoice(storage?: Storage | null): ThemeChoice {
  const store = storageOrNull(storage);
  if (!store) {
    return DEFAULT_THEME;
  }
  try {
    return normalizeThemeChoice(store.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveThemeChoice(
  choice: ThemeChoice,
  storage?: Storage | null,
): ThemeChoice {
  const normalized = normalizeThemeChoice(choice);
  const store = storageOrNull(storage);
  try {
    store?.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
  return normalized;
}

/** The operating system's current appearance; dark when it cannot be read. */
export function systemTheme(): ResolvedTheme {
  try {
    return globalThis.matchMedia?.("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}

export function resolveTheme(choice: ThemeChoice): ResolvedTheme {
  return choice === "system" ? systemTheme() : choice;
}

export function themeLabel(choice: ThemeChoice): string {
  return (
    THEME_OPTIONS.find((option) => option.id === choice)?.label ?? "Default Dark"
  );
}

export interface ThemeRoot {
  dataset: {
    theme?: string;
    themeChoice?: string;
    themeTone?: string;
  };
}

const registeredRoots = new Set<ThemeRoot>();
let currentChoice: ThemeChoice = DEFAULT_THEME;

function syncRoot(
  root: ThemeRoot,
  resolved: ResolvedTheme,
  choice: ThemeChoice,
): void {
  root.dataset.theme = resolved;
  root.dataset.themeChoice = choice;
  root.dataset.themeTone = themeAppearance(resolved);
}

/**
 * Applies a choice to the document root and every registered detached window.
 * Returns the concrete theme that is now active.
 */
export function applyTheme(choice: ThemeChoice, root?: ThemeRoot): ResolvedTheme {
  const normalized = normalizeThemeChoice(choice);
  const resolved = resolveTheme(normalized);
  currentChoice = normalized;

  const target =
    root ??
    (typeof document === "undefined"
      ? undefined
      : (document.documentElement as ThemeRoot));
  if (target) {
    syncRoot(target, resolved, normalized);
  }
  for (const registered of registeredRoots) {
    syncRoot(registered, resolved, normalized);
  }
  if (target && typeof document !== "undefined") {
    document.dispatchEvent(
      new CustomEvent("fsrs-cards:theme-changed", {
        detail: { choice: normalized, theme: resolved },
      }),
    );
  }
  return resolved;
}

/**
 * Keeps a same-origin detached window in step with the main window. Returns a
 * cleanup function; call it when the detached window closes.
 */
export function registerThemeRoot(root: ThemeRoot): () => void {
  registeredRoots.add(root);
  syncRoot(root, resolveTheme(currentChoice), currentChoice);
  return () => {
    registeredRoots.delete(root);
  };
}

/**
 * Applies the stored theme and keeps it current when the OS appearance or
 * another window changes it. Call once, before rendering the workbench.
 */
export function initTheme(): void {
  applyTheme(loadThemeChoice());
  if (typeof window === "undefined") {
    return;
  }

  try {
    const media = globalThis.matchMedia?.("(prefers-color-scheme: light)");
    media?.addEventListener("change", () => {
      if (loadThemeChoice() === "system") {
        applyTheme("system");
      }
    });
  } catch {
    // The OS preference is unavailable; the current choice still applies.
  }

  window.addEventListener("storage", (event) => {
    if (event.key === THEME_STORAGE_KEY) {
      applyTheme(loadThemeChoice());
    }
  });
}
