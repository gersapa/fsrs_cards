import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const SOURCE_ROOT = resolve(fileURLToPath(new URL("../src", import.meta.url)));
const PANELS_ROOT = join(SOURCE_ROOT, "panels");
const REGISTRY = join(SOURCE_ROOT, "shell", "panelRegistry");

/**
 * Panels are independent features. They may import shared shell services and
 * their own files, but never another panel, the panel registry, Dockview, or a
 * Tauri API. This is the frontend counterpart of the backend import-boundary
 * test and is enforced before the registry becomes self-registering.
 */
const IMPORT_RE =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

function stripExtension(path: string): string {
  return path.replace(/\.(?:ts|tsx|js|jsx)$/, "");
}

function panelName(file: string): string {
  return relative(PANELS_ROOT, file).split(/[\\/]/)[0] ?? "";
}

function violationsIn(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const panel = panelName(file);
  const found: string[] = [];
  for (const match of text.matchAll(IMPORT_RE)) {
    const specifier = match[1]!;
    const label = relative(SOURCE_ROOT, file).replaceAll("\\", "/");

    if (
      specifier === "dockview" ||
      specifier.startsWith("dockview/") ||
      specifier === "dockview-react" ||
      specifier.startsWith("dockview-react/")
    ) {
      found.push(`${label} imports ${specifier}`);
      continue;
    }
    if (specifier.startsWith("@tauri-apps/")) {
      found.push(`${label} imports ${specifier}`);
      continue;
    }
    if (specifier.includes("shell/panelRegistry")) {
      found.push(`${label} imports the panel registry`);
      continue;
    }

    const aliasPanel = specifier.match(/^(?:@\/)?panels\/([^/]+)\//);
    if (aliasPanel && aliasPanel[1] !== panel) {
      found.push(`${label} imports panel ${aliasPanel[1]} via ${specifier}`);
      continue;
    }

    if (!specifier.startsWith(".")) {
      continue;
    }
    const target = stripExtension(resolve(dirname(file), specifier));
    if (target === REGISTRY) {
      found.push(`${label} imports the panel registry`);
      continue;
    }
    const targetRelative = relative(SOURCE_ROOT, target).replaceAll("\\", "/");
    if (targetRelative.startsWith("panels/")) {
      const targetPanel = targetRelative.split("/")[1];
      if (targetPanel && targetPanel !== panel) {
        found.push(`${label} imports panel ${targetPanel} via ${specifier}`);
      }
    }
  }
  return found;
}

describe("panel import boundaries", () => {
  it("panels never import another panel, the registry, Dockview, or Tauri", () => {
    const offenders = sourceFiles(PANELS_ROOT).flatMap(violationsIn).sort();
    expect(offenders).toEqual([]);
  });
});
