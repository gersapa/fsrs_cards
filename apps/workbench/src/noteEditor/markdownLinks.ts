/**
 * Pure inline-link scanning for the Markdown field editor.
 *
 * Only complete inline links `[label](target)` are returned. Images, reference
 * links, autolinks, malformed links, and anything inside inline code or fenced
 * code are left alone. No DOM or CodeMirror imports, so the range rules can be
 * unit-tested directly.
 */

export interface MarkdownLink {
  /** Start of the link (the leading `!` for an image). */
  from: number;
  /** Position after the closing `)`. */
  to: number;
  labelFrom: number;
  labelTo: number;
  label: string;
  target: string;
  isImage: boolean;
}

export interface LinkRange {
  from: number;
  to: number;
}

function destinationOf(inner: string): string | null {
  const trimmed = inner.trim();
  if (trimmed.startsWith("<")) {
    const end = trimmed.indexOf(">");
    return end === -1 ? null : trimmed.slice(1, end).trim() || null;
  }
  let depth = 0;
  let index = 0;
  for (; index < trimmed.length; index += 1) {
    const character = trimmed[index] ?? "";
    if (character === "\\") {
      index += 1;
      continue;
    }
    if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      if (depth === 0) {
        break;
      }
      depth -= 1;
    } else if (depth === 0 && /\s/.test(character)) {
      break;
    }
  }
  return trimmed.slice(0, index) || null;
}

function scanLink(
  text: string,
  bracketIndex: number,
  isImage: boolean,
  allowEmptyLabel: boolean,
): MarkdownLink | null {
  let depth = 1;
  let cursor = bracketIndex + 1;
  while (cursor < text.length) {
    const character = text[cursor];
    if (character === "\\") {
      cursor += 2;
      continue;
    }
    if (character === "[") {
      depth += 1;
    } else if (character === "]") {
      depth -= 1;
      if (depth === 0) {
        break;
      }
    }
    cursor += 1;
  }
  if (cursor >= text.length || text[cursor] !== "]") {
    return null;
  }
  const labelFrom = bracketIndex + 1;
  const labelTo = cursor;
  if (text[labelTo + 1] !== "(") {
    return null;
  }

  let parenDepth = 1;
  let inAngle = false;
  let end = labelTo + 2;
  while (end < text.length) {
    const character = text[end];
    if (character === "\\") {
      end += 2;
      continue;
    }
    if (inAngle) {
      if (character === ">") {
        inAngle = false;
      }
      end += 1;
      continue;
    }
    if (character === "<") {
      inAngle = true;
      end += 1;
      continue;
    }
    if (character === "(") {
      parenDepth += 1;
    } else if (character === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) {
        break;
      }
    }
    end += 1;
  }
  if (end >= text.length || text[end] !== ")") {
    return null;
  }

  const target = destinationOf(text.slice(labelTo + 2, end));
  const label = text.slice(labelFrom, labelTo);
  if (target === null || (!allowEmptyLabel && label.trim() === "")) {
    return null;
  }
  return {
    from: isImage ? bracketIndex - 1 : bracketIndex,
    to: end + 1,
    labelFrom,
    labelTo,
    label,
    target,
    isImage,
  };
}

export function findMarkdownLinks(
  text: string,
  options: { allowEmptyLabel?: boolean } = {},
): MarkdownLink[] {
  const allowEmptyLabel = options.allowEmptyLabel ?? false;
  const links: MarkdownLink[] = [];
  let index = 0;
  let lineStart = true;
  let fence: { character: string; length: number } | null = null;

  while (index < text.length) {
    if (lineStart) {
      const newline = text.indexOf("\n", index);
      const end = newline === -1 ? text.length : newline;
      const line = text.slice(index, end);
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (fence !== null) {
        if (
          marker &&
          marker[1]![0] === fence.character &&
          marker[1]!.length >= fence.length
        ) {
          fence = null;
        }
        index = newline === -1 ? text.length : newline + 1;
        lineStart = true;
        continue;
      }
      if (marker) {
        fence = { character: marker[1]![0]!, length: marker[1]!.length };
        index = newline === -1 ? text.length : newline + 1;
        lineStart = true;
        continue;
      }
    }

    const character = text[index];
    if (character === "\\") {
      index += 2;
      lineStart = false;
      continue;
    }
    if (character === "`") {
      let run = 1;
      while (text[index + run] === "`") {
        run += 1;
      }
      const close = text.indexOf("`".repeat(run), index + run);
      if (close !== -1) {
        index = close + run;
        lineStart = false;
        continue;
      }
      index += run;
      lineStart = false;
      continue;
    }
    if (character === "!" && text[index + 1] === "[") {
      const link = scanLink(text, index + 1, true, allowEmptyLabel);
      if (link !== null) {
        links.push(link);
        index = link.to;
        lineStart = false;
        continue;
      }
    }
    if (character === "[") {
      const link = scanLink(text, index, false, allowEmptyLabel);
      if (link !== null) {
        links.push(link);
        index = link.to;
        lineStart = false;
        continue;
      }
    }
    if (character === "\n") {
      lineStart = true;
    } else {
      lineStart = false;
    }
    index += 1;
  }

  return links;
}

/** A caret strictly inside a link, or a selection intersecting it, edits it. */
export function selectionRevealsLink(
  link: MarkdownLink,
  ranges: readonly LinkRange[],
): boolean {
  return ranges.some((range) =>
    range.from === range.to
      ? link.from < range.from && range.from < link.to
      : range.from < link.to && range.to > link.from,
  );
}

/** Links that should hide their syntax and show only the label. */
export function renderedLinks(
  links: readonly MarkdownLink[],
  ranges: readonly LinkRange[],
): MarkdownLink[] {
  return links.filter(
    (link) => !link.isImage && !selectionRevealsLink(link, ranges),
  );
}

export function linkAtPoint(
  links: readonly MarkdownLink[],
  position: number,
): MarkdownLink | null {
  return (
    links.find((link) => link.from <= position && position <= link.to) ?? null
  );
}

/** Backspace immediately after a rendered link removes the whole link. */
export function backspaceDeletion(
  links: readonly MarkdownLink[],
  position: number,
): LinkRange | null {
  const link = links.find((candidate) => candidate.to === position);
  return link ? { from: link.from, to: link.to } : null;
}

/** Delete immediately before a rendered link removes the whole link. */
export function deleteKeyDeletion(
  links: readonly MarkdownLink[],
  position: number,
): LinkRange | null {
  const link = links.find((candidate) => candidate.from === position);
  return link ? { from: link.from, to: link.to } : null;
}

/** A selection anywhere inside a link is widened to the whole link. */
export function expandSelectionDeletion(
  links: readonly MarkdownLink[],
  from: number,
  to: number,
): LinkRange | null {
  if (from === to) {
    return null;
  }
  const link = links.find(
    (candidate) => from >= candidate.from && to <= candidate.to,
  );
  return link ? { from: link.from, to: link.to } : null;
}

/** The label text shown by the rendered link (escapes removed). */
export function displayLabel(label: string): string {
  return label.replace(/\\([\\`*_[\]{}()#!|~<>])/g, "$1");
}
