/**
 * Lazy Mermaid rendering shared by every rendered Markdown surface.
 *
 * Mermaid v13 renders without a browser DOM, so the SVG is produced by a
 * pure call and React inserts it as markup. `securityLevel: "strict"` keeps
 * diagram links inert/sanitized (only http, https, and mailto survive), and
 * the library's own SVG allowlist rejects scripts, event handlers, and
 * unsafe URL schemes. No diagram text may change the security level.
 */

export type MermaidTone = "light" | "dark";

type MermaidApi = typeof import("mermaid")["default"];

let mermaidPromise: Promise<MermaidApi> | null = null;

function loadMermaid(): Promise<MermaidApi> {
  if (mermaidPromise === null) {
    mermaidPromise = import("mermaid")
      .then((module) => module.default)
      .catch((error: unknown) => {
        mermaidPromise = null;
        throw error;
      });
  }
  return mermaidPromise;
}

export interface RenderMermaidOptions {
  /** Unique prefix for the SVG id and internal ids on this page. */
  id: string;
  tone: MermaidTone;
}

/** Render diagram source to a self-contained, sanitized SVG string. */
export async function renderMermaidDiagram(
  source: string,
  options: RenderMermaidOptions,
): Promise<string> {
  const mermaid = await loadMermaid();
  const result = await mermaid.render(options.id, source, {
    config: {
      securityLevel: "strict",
      theme: options.tone === "dark" ? "dark" : "default",
    },
  });
  return result.svg;
}

/** A short, single-line reason for a failed diagram render. */
export function mermaidErrorMessage(error: unknown): string {
  const raw =
    error !== null && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error);
  const line = raw.split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (line === "") {
    return "Mermaid diagram could not be rendered.";
  }
  return line.length > 180 ? `${line.slice(0, 177)}…` : line;
}
