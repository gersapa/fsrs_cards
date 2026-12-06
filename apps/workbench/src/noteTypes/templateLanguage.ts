/**
 * The Anki-compatible card-template language.
 *
 * Mirrors `modules/content/template_language.py`: text and `{{…}}` tokens. A token
 * is a field, a special field, a generated marker, a conditional section, or a
 * filter. Previews parse unsaved drafts locally, so this implementation must stay
 * in lockstep with the Python one; both are exercised by the shared fixture table.
 */

import { NOTE_FIELD_KINDS, noteFieldKind } from "./noteFields";

export const SPECIAL_FIELDS: ReadonlySet<string> = new Set([
  "FrontSide",
  "Tags",
  "Type",
  "Deck",
  "Subdeck",
  "Card",
  "CardFlag",
  "CardID",
]);

export const VIRTUAL_TOKENS: ReadonlySet<string> = new Set([
  "choices",
  "correct_answers",
]);

export const SUPPORTED_FILTERS: ReadonlySet<string> = new Set([
  "text",
  "hint",
  "type",
  "furigana",
  "kana",
  "kanji",
  "tag",
]);

export const UNSUPPORTED_FILTERS: ReadonlySet<string> = new Set([
  "cloze",
  "tts",
  "tts-voices",
  "cloze-only",
]);

export const TYPE_MODIFIERS = ["nc", "ci"] as const;

const TOKEN = /\{\{([^{}]+?)\}\}/g;
const BLOCK_BREAK = /<\s*(?:br|\/p|\/div|\/li|\/tr)\s*\/?\s*>/gi;
const TAG = /<[^>]+>/g;
const RUBY = /([^\[\]\s]+)\[([^\[\]]*)\]/g;

export type TemplateNode =
  | { kind: "text"; text: string }
  | { kind: "name"; name: string }
  | { kind: "filter"; name: string; argument: string; modifiers: string[] }
  | { kind: "conditional"; name: string; positive: boolean; children: TemplateNode[] };

export interface RenderRun {
  kind:
    | "text"
    | "choices"
    | "correct_answers"
    | "hint"
    | "type"
    | "user_note"
    | "ai_note";
  text?: string;
  modifiers?: string[];
}

export class TemplateSyntaxError extends Error {
  readonly token: string;

  constructor(message: string, token = "") {
    super(message);
    this.name = "TemplateSyntaxError";
    this.token = token;
  }
}

export function htmlToText(value: string): string {
  return decodeEntities(value.replace(BLOCK_BREAK, "\n").replace(TAG, ""));
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseExpression(
  inner: string,
  strict: boolean,
  token: string,
): TemplateNode {
  // Tag prefixes contain "::", so take everything after the first colon
  // instead of splitting the token into filter/modifier segments.
  const tag = /^tag:(.*)$/is.exec(inner);
  if (tag) {
    const argument = (tag[1] ?? "").trim();
    if (strict && !argument) {
      throw new TemplateSyntaxError("the tag: filter needs a tag prefix", token);
    }
    return { kind: "filter", name: "tag", argument, modifiers: [] };
  }
  const parts = inner.split(":").map((part) => part.trim());
  const head = (parts[0] ?? "").toLowerCase();
  let name: string | null = null;
  if (head.startsWith("tts")) {
    if (parts.length >= 2) {
      name = "tts";
    }
  } else if (
    parts.length >= 2 &&
    (SUPPORTED_FILTERS.has(head) || UNSUPPORTED_FILTERS.has(head))
  ) {
    name = head;
  }
  if (name === null) {
    return { kind: "name", name: inner };
  }
  const argument = parts[parts.length - 1] ?? "";
  const modifiers = parts.slice(1, -1).map((part) => part.toLowerCase()).filter(Boolean);
  if (strict) {
    if (!argument) {
      throw new TemplateSyntaxError("template filter {{...}} needs a field name", token);
    }
    if (!SUPPORTED_FILTERS.has(name)) {
      throw new TemplateSyntaxError(`the ${name}: filter is not supported yet`, token);
    }
    if (name !== "type" && modifiers.length > 0) {
      throw new TemplateSyntaxError(`the ${name}: filter does not take modifiers`, token);
    }
    for (const modifier of modifiers) {
      if (!TYPE_MODIFIERS.includes(modifier as (typeof TYPE_MODIFIERS)[number])) {
        throw new TemplateSyntaxError(
          `unknown template filter modifier ${JSON.stringify(modifier)}`,
          token,
        );
      }
    }
    if (new Set(modifiers).size !== modifiers.length) {
      throw new TemplateSyntaxError("a template filter modifier appears twice", token);
    }
  }
  return { kind: "filter", name, argument, modifiers };
}

export function parseTemplate(
  source: string,
  { strict = false }: { strict?: boolean } = {},
): TemplateNode[] {
  const root: TemplateNode[] = [];
  const stack: Array<{
    name: string;
    positive: boolean;
    children: TemplateNode[];
  }> = [{ name: "", positive: true, children: root }];
  let position = 0;
  for (const match of source.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    const prefix = source.slice(position, index);
    if (prefix) {
      stack[stack.length - 1]!.children.push({ kind: "text", text: prefix });
    }
    position = index + match[0].length;
    const raw = match[1] ?? "";
    const inner = raw.trim();
    if (!inner) {
      stack[stack.length - 1]!.children.push({ kind: "text", text: match[0] });
      continue;
    }
    const marker = inner[0];
    if (marker === "#" || marker === "^") {
      const name = inner.slice(1).trim();
      if (strict && !name) {
        throw new TemplateSyntaxError(
          "a conditional template section needs a name",
          match[0],
        );
      }
      stack.push({ name, positive: marker === "#", children: [] });
      continue;
    }
    if (marker === "/") {
      const name = inner.slice(1).trim();
      if (stack.length === 1) {
        if (strict) {
          throw new TemplateSyntaxError(
            `closing {{/${name}}} has no open section`,
            match[0],
          );
        }
        continue;
      }
      const open = stack[stack.length - 1]!;
      if (name !== open.name) {
        if (strict) {
          throw new TemplateSyntaxError(
            `closing {{/${name}}} does not match {{${open.positive ? "#" : "^"}${open.name}}}`,
            match[0],
          );
        }
        continue;
      }
      stack.pop();
      stack[stack.length - 1]!.children.push({
        kind: "conditional",
        name: open.name,
        positive: open.positive,
        children: open.children,
      });
      continue;
    }
    stack[stack.length - 1]!.children.push(parseExpression(inner, strict, match[0]));
  }
  const trailing = source.slice(position);
  if (trailing) {
    stack[stack.length - 1]!.children.push({ kind: "text", text: trailing });
  }
  if (stack.length > 1) {
    if (strict) {
      const open = stack[stack.length - 1]!;
      throw new TemplateSyntaxError(
        `conditional {{${open.positive ? "#" : "^"}${open.name}}} is never closed`,
        `{{${open.positive ? "#" : "^"}${open.name}}}`,
      );
    }
    while (stack.length > 1) {
      const open = stack.pop()!;
      stack[stack.length - 1]!.children.push({
        kind: "conditional",
        name: open.name,
        positive: open.positive,
        children: open.children,
      });
    }
  }
  return root;
}

export function walkNodes(nodes: TemplateNode[]): TemplateNode[] {
  const found: TemplateNode[] = [];
  for (const node of nodes) {
    found.push(node);
    if (node.kind === "conditional") {
      found.push(...walkNodes(node.children));
    }
  }
  return found;
}

interface RenderOptions {
  fields: Record<string, string>;
  specials?: Record<string, string>;
  virtualTokens?: ReadonlySet<string>;
  virtualText?: Record<string, string>;
  frontSide?: RenderRun[];
}

function resolveRaw(
  name: string,
  fields: Record<string, string>,
  specials: Record<string, string> | undefined,
): string | null {
  if (Object.prototype.hasOwnProperty.call(fields, name)) {
    return fields[name] ?? "";
  }
  if (specials && Object.prototype.hasOwnProperty.call(specials, name)) {
    return specials[name] ?? "";
  }
  return null;
}

function truthy(
  name: string,
  fields: Record<string, string>,
  specials: Record<string, string> | undefined,
  frontSide: RenderRun[],
): boolean {
  if (name === "FrontSide") {
    return frontSide.length > 0;
  }
  const raw = resolveRaw(name, fields, specials);
  return raw !== null && htmlToText(raw).trim() !== "";
}

function rubyText(value: string): string {
  let last = 0;
  const parts: string[] = [];
  for (const match of value.matchAll(RUBY)) {
    const index = match.index ?? 0;
    if (index > last) {
      parts.push(escapeHtml(value.slice(last, index)));
    }
    const base = match[1] ?? "";
    const reading = (match[2] ?? "").trim();
    parts.push(
      reading
        ? `<ruby>${escapeHtml(base)}<rt>${escapeHtml(reading)}</rt></ruby>`
        : escapeHtml(base),
    );
    last = index + match[0].length;
  }
  parts.push(escapeHtml(value.slice(last)));
  return parts.join("");
}

function kanaText(value: string): string {
  let last = 0;
  const parts: string[] = [];
  for (const match of value.matchAll(RUBY)) {
    const index = match.index ?? 0;
    if (index > last) {
      parts.push(escapeHtml(value.slice(last, index)));
    }
    const base = match[1] ?? "";
    const reading = (match[2] ?? "").trim();
    parts.push(escapeHtml(reading || base));
    last = index + match[0].length;
  }
  parts.push(escapeHtml(value.slice(last)));
  return parts.join("");
}

function kanjiText(value: string): string {
  let last = 0;
  const parts: string[] = [];
  for (const match of value.matchAll(RUBY)) {
    const index = match.index ?? 0;
    if (index > last) {
      parts.push(escapeHtml(value.slice(last, index)));
    }
    parts.push(escapeHtml(match[1] ?? ""));
    last = index + match[0].length;
  }
  parts.push(escapeHtml(value.slice(last)));
  return parts.join("");
}

/** Humanized value of the first tag under a prefix, mirroring the backend. */
export function tagValue(tags: string, prefix: string): string {
  const wanted = prefix.trim().replace(/^:+|:+$/g, "");
  if (!wanted) {
    return "";
  }
  for (const tag of tags.split(/\s+/)) {
    let raw: string;
    if (tag.startsWith(`${wanted}::`)) {
      raw = tag.slice(wanted.length + 2);
    } else if (tag === wanted) {
      raw = "";
    } else {
      continue;
    }
    const value = raw.replace(/[-_]+/g, " ").trim();
    if (!value) {
      return "";
    }
    return value.charAt(0).toUpperCase() + value.slice(1);
  }
  return "";
}

function filterRun(
  node: Extract<TemplateNode, { kind: "filter" }>,
  fields: Record<string, string>,
  specials: Record<string, string> | undefined,
): RenderRun | null {
  if (node.name === "tag") {
    return {
      kind: "text",
      text: escapeHtml(tagValue(specials?.Tags ?? "", node.argument)),
    };
  }
  const raw = resolveRaw(node.argument, fields, specials) ?? "";
  switch (node.name) {
    case "text": {
      const value = escapeHtml(htmlToText(raw));
      const noteKind = noteFieldKind(node.argument);
      return noteKind && value.trim()
        ? { kind: noteKind, text: value }
        : { kind: "text", text: value };
    }
    case "hint":
      return raw ? { kind: "hint", text: raw } : null;
    case "type": {
      const expected = htmlToText(raw).trim();
      return expected
        ? { kind: "type", text: expected, modifiers: node.modifiers }
        : null;
    }
    case "furigana":
      return { kind: "text", text: rubyText(htmlToText(raw)) };
    case "kana":
      return { kind: "text", text: kanaText(htmlToText(raw)) };
    case "kanji":
      return { kind: "text", text: kanjiText(htmlToText(raw)) };
    default:
      return null;
  }
}

export function renderTemplateRuns(
  nodes: TemplateNode[],
  options: RenderOptions,
): RenderRun[] {
  const {
    fields,
    specials,
    virtualTokens = new Set<string>(),
    virtualText = {},
    frontSide = [],
  } = options;
  const runs: RenderRun[] = [];
  const appendText = (value: string) => {
    if (!value) {
      return;
    }
    const last = runs[runs.length - 1];
    if (last?.kind === "text") {
      last.text = (last.text ?? "") + value;
    } else {
      runs.push({ kind: "text", text: value });
    }
  };
  for (const node of nodes) {
    if (node.kind === "text") {
      appendText(node.text);
    } else if (node.kind === "name") {
      if (Object.prototype.hasOwnProperty.call(virtualText, node.name)) {
        appendText(virtualText[node.name] ?? "");
      } else if (virtualTokens.has(node.name)) {
        runs.push({
          kind: node.name === "correct_answers" ? "correct_answers" : "choices",
        });
      } else if (node.name === "FrontSide") {
        runs.push(...frontSide);
      } else if (
        specials &&
        Object.prototype.hasOwnProperty.call(specials, node.name)
      ) {
        appendText(escapeHtml(specials[node.name] ?? ""));
      } else {
        const value = fields[node.name] ?? "";
        const noteKind = noteFieldKind(node.name);
        if (noteKind && htmlToText(value).trim()) {
          runs.push({ kind: noteKind, text: value });
        } else {
          appendText(value);
        }
      }
    } else if (node.kind === "filter") {
      const run = filterRun(node, fields, specials);
      if (run) {
        if (run.kind === "text") {
          appendText(run.text ?? "");
        } else {
          runs.push(run);
        }
      }
    } else if (node.kind === "conditional") {
      const include = truthy(node.name, fields, specials, frontSide);
      if (include === node.positive) {
        for (const run of renderTemplateRuns(node.children, options)) {
          if (run.kind === "text") {
            appendText(run.text ?? "");
          } else {
            runs.push(run);
          }
        }
      }
    }
  }
  return runs;
}

export function runsText(
  runs: RenderRun[],
  { includeNotes = true }: { includeNotes?: boolean } = {},
): string {
  return runs
    .filter(
      (run) =>
        run.kind === "text" ||
        (includeNotes && NOTE_FIELD_KINDS.has(run.kind)),
    )
    .map((run) => run.text ?? "")
    .join("");
}

export function rewriteTemplate(
  source: string,
  { rename = {}, removed = new Set<string>() }: {
    rename?: Record<string, string>;
    removed?: ReadonlySet<string>;
  } = {},
): string {
  const parts: string[] = [];
  let position = 0;
  for (const match of source.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    parts.push(source.slice(position, index));
    position = index + match[0].length;
    const inner = (match[1] ?? "").trim();
    if (!inner) {
      parts.push(match[0]);
      continue;
    }
    const marker = inner[0]!;
    if (marker === "#" || marker === "^" || marker === "/") {
      const name = inner.slice(1).trim();
      if (removed.has(name)) {
        continue;
      }
      parts.push(`{{${marker}${rename[name] ?? name}}}`);
      continue;
    }
    if (/^tag:/i.test(inner)) {
      // Tag prefixes are not field names; leave the filter intact.
      parts.push(match[0]);
      continue;
    }
    const segments = inner.split(":").map((part) => part.trim());
    const head = (segments[0] ?? "").toLowerCase();
    if (
      segments.length >= 2 &&
      (SUPPORTED_FILTERS.has(head) || UNSUPPORTED_FILTERS.has(head))
    ) {
      const argument = segments[segments.length - 1] ?? "";
      if (removed.has(argument)) {
        continue;
      }
      segments[segments.length - 1] = rename[argument] ?? argument;
      parts.push(`{{${segments.join(":")}}}`);
      continue;
    }
    if (removed.has(inner)) {
      continue;
    }
    parts.push(`{{${rename[inner] ?? inner}}}`);
  }
  parts.push(source.slice(position));
  return parts.join("");
}
