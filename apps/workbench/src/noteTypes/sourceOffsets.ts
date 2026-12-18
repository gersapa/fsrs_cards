/**
 * Source-position support for the inline formatting toolbar.
 *
 * `rehypeSourceOffsets` wraps rendered text nodes in `<span data-md-start
 * data-md-end>` markers only when a text node's raw Markdown slice equals its
 * rendered value. Anything else (entities, escapes, generated math) stays
 * unannotated, and the selection resolver then hides the toolbar instead of
 * guessing at an offset.
 */

interface HastPosition {
  start?: { offset?: number };
  end?: { offset?: number };
}

interface HastNode {
  type?: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  position?: HastPosition;
}

function annotate(node: HastNode, source: string): void {
  if (!Array.isArray(node.children)) {
    return;
  }
  const next: HastNode[] = [];
  for (const child of node.children) {
    if (
      child.type === "text" &&
      typeof child.value === "string" &&
      child.value.length > 0
    ) {
      const start: number | undefined = child.position?.start?.offset;
      const end: number | undefined = child.position?.end?.offset;
      if (
        typeof start === "number" &&
        typeof end === "number" &&
        end - start === child.value.length &&
        source.slice(start, end) === child.value
      ) {
        next.push({
          type: "element",
          tagName: "span",
          properties: { dataMdStart: start, dataMdEnd: end },
          children: [child],
        });
        continue;
      }
      next.push(child);
      continue;
    }
    if (
      child.type === "element" ||
      child.type === "root"
    ) {
      annotate(child, source);
    }
    next.push(child);
  }
  node.children = next;
}

export function rehypeSourceOffsets(options: {
  source: string;
}): (tree: unknown) => void {
  return (tree: unknown) => {
    annotate(tree as HastNode, options.source);
  };
}

/**
 * Map an offset in the normalized render source back to the original field
 * source. `normalizeCardMath` deletes doubled delimiter backslashes and
 * inserts line breaks around mid-line display math, so walk both strings and
 * treat an unmatched newline in the normalized source as an insertion.
 */
export function buildNormalizedOffsetMap(
  original: string,
  normalized: string,
): number[] {
  const map = new Array<number>(normalized.length + 1);
  let originalIndex = 0;
  for (
    let normalizedIndex = 0;
    normalizedIndex < normalized.length;
    normalizedIndex += 1
  ) {
    const target = normalized[normalizedIndex];
    if (originalIndex >= original.length) {
      map[normalizedIndex] = original.length;
      continue;
    }
    if (original[originalIndex] === target) {
      map[normalizedIndex] = originalIndex;
      originalIndex += 1;
      continue;
    }
    if (target === "\n") {
      map[normalizedIndex] = originalIndex;
      continue;
    }
    while (
      originalIndex < original.length &&
      original[originalIndex] !== target
    ) {
      originalIndex += 1;
    }
    map[normalizedIndex] = originalIndex;
    if (originalIndex < original.length) {
      originalIndex += 1;
    }
  }
  map[normalized.length] = original.length;
  return map;
}
