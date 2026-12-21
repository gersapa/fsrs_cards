/**
 * Detects a fenced `mermaid` code block in the rendered Markdown tree.
 *
 * The check runs on the hast node passed to the `pre` component so that source
 * offsets (editable `CardMarkdown`) or any wrapper elements inside the block do
 * not hide the language class.
 */

interface HastNode {
  type?: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function classNames(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  if (typeof value === "string") {
    return value.split(/\s+/).filter(Boolean);
  }
  return [];
}

function textOf(node: HastNode): string {
  if (node.type === "text") {
    return typeof node.value === "string" ? node.value : "";
  }
  if (!Array.isArray(node.children)) {
    return "";
  }
  return node.children.map(textOf).join("");
}

/** Returns the Mermaid source of a `<pre><code class="language-mermaid">` node. */
export function mermaidSourceFromPre(node: unknown): string | null {
  if (node === null || typeof node !== "object") {
    return null;
  }
  const pre = node as HastNode;
  if (pre.tagName !== "pre") {
    return null;
  }
  const code = (pre.children ?? []).find((child) => child.tagName === "code");
  if (code === undefined) {
    return null;
  }
  const classes = classNames(code.properties?.className);
  if (
    !classes.some((name) => name.toLowerCase() === "language-mermaid")
  ) {
    return null;
  }
  return textOf(code);
}
