import { scopedCss } from "./scopedCss";

/**
 * App-level default presentation for card content.
 *
 * Every card surface injects this stylesheet *before* the template's own CSS,
 * scoped under the same private class. The template's CSS therefore wins every
 * equal-specificity tie, and the CSS modules remain the structural fallback.
 *
 * Constraints (enforced by tests):
 * - no at-rules: `scopedCss` drops everything except `@media`;
 * - one selector per rule: `scopedCss` prefixes only the first selector in a
 *   comma list;
 * - `fsrs-*` hooks sit inside `:where()` so a default rule carries only the
 *   scope class's specificity. A bare element selector in a template CSS then
 *   overrides it by order.
 *
 * Values mirror `TemplateSegments.module.css`, `CardMarkdown.module.css`, and
 * `OcclusionCard.module.css`. This is a default, not a restyle: keep them in
 * lockstep.
 */
export const CONTENT_DEFAULT_CSS = `:where(.fsrs-segments) {
  display: block;
  min-width: 0;
  max-width: 80ch;
  margin-inline: 0;
  white-space: normal;
}

/* Front and back field text share the card's base size: 1em of the surface. */
:where(.fsrs-text) {
  font-size: 1em;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: inherit;
}

:where(.fsrs-note) {
  --note-accent: var(--note-user-accent);
  margin: 12px 0;
  padding: 8px 12px;
  border-inline-start: 3px solid var(--note-accent);
  border-radius: 4px;
  overflow-wrap: anywhere;
}

:where(.fsrs-note--user) {
  --note-accent: var(--note-user-accent);
}

:where(.fsrs-note--ai) {
  --note-accent: var(--note-ai-accent);
}

:where(.fsrs-note-heading) {
  display: flex;
  gap: 6px;
  align-items: center;
  margin: 0 0 10px;
  font-size: 0.78em;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--text-primary);
  text-transform: uppercase;
}

:where(.fsrs-note-dot) {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  background: var(--note-accent);
  border-radius: 50%;
}

/* Added fields (User note / AI note) sit at 0.9x the front/back text.
   Edit this rule directly or on its Customize copy in Styling to change the
   ratio for a note type. */
:where(.fsrs-note-body) {
  font-size: 0.9em;
  line-height: 1.6;
}

:where(.fsrs-field) {
  min-width: 0;
  font-size: 1.1em;
}

:where(.fsrs-field--question) {
  min-width: 0;
}

:where(.fsrs-field--answer) {
  min-width: 0;
  margin-top: 14px;
  padding: 2px 0 2px 14px;
  border-left: 4px solid var(--answer-accent);
}

:where(.fsrs-field-label) {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 3px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.1em;
  line-height: 1.4;
  color: var(--text-muted);
  text-transform: uppercase;
}

:where(.fsrs-field--answer) :where(.fsrs-field-label) {
  color: var(--answer-accent-text);
}

:where(.fsrs-field--question) :where(.fsrs-field-label) {
  color: var(--question-accent-text);
}

:where(.fsrs-choices) {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 0;
  margin: 12px 0 0;
  list-style: none;
}

:where(.fsrs-choice) {
  display: flex;
  flex-direction: row;
  gap: 8px;
  align-items: flex-start;
  padding: 6px 0;
  font-size: inherit;
  font-weight: 400;
  letter-spacing: normal;
  line-height: 1.4;
  color: var(--text-primary);
  text-transform: none;
  background: transparent;
  border: none;
  border-radius: 0;
}

label:where(.fsrs-choice) {
  cursor: pointer;
}

:where(.fsrs-choice--selected) {
  background: var(--accent-soft);
}

:where(.fsrs-choice--correct) {
  color: var(--success);
}

:where(.fsrs-choice--wrong) {
  color: var(--danger);
}

:where(.fsrs-choice--muted) {
  color: var(--text-muted);
}

:where(.fsrs-choice--disabled) {
  cursor: default;
  opacity: 0.7;
}

:where(.fsrs-choice-control) {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  height: 1.4em;
  height: 1lh;
}

:where(.fsrs-choice) input {
  display: inline-block;
  width: 14px;
  height: 14px;
  padding: 0;
  margin: 0;
  background: transparent;
  border: none;
  border-radius: 0;
  accent-color: var(--focus);
}

:where(.fsrs-choice-letter) {
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
}

:where(.fsrs-choice-text) {
  flex: 1 1 auto;
  overflow-wrap: anywhere;
}

:where(.fsrs-correct-answers) {
  font-size: inherit;
  line-height: 1.6;
  color: var(--text-primary);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

:where(.fsrs-pending) {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
}

:where(.fsrs-hint) {
  margin-top: 8px;
}

:where(.fsrs-hint-toggle) {
  padding: 0;
  font: inherit;
  color: var(--accent);
  text-decoration: underline;
  cursor: pointer;
  background: none;
  border: none;
}

:where(.fsrs-hint-text) {
  padding: 6px 10px;
  margin-top: 6px;
  font-size: inherit;
  line-height: 1.6;
  background: var(--surface-raised, transparent);
  border-left: 2px solid var(--border);
}

:where(.fsrs-typed) {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 8px 0;
}

:where(.fsrs-typed-input) {
  width: 100%;
  max-width: 420px;
  padding: 6px 9px;
  font: inherit;
  color: var(--text-primary);
  background: var(--surface, transparent);
  border: 1px solid var(--border);
  border-radius: 4px;
}

:where(.fsrs-typed-input):focus {
  border-color: var(--focus);
  outline: none;
}

:where(.fsrs-typed-expected) {
  font-size: 12px;
  color: var(--text-muted);
}

:where(.fsrs-typed--good) :where(.fsrs-typed-input) {
  border-color: var(--success);
}

:where(.fsrs-typed--bad) :where(.fsrs-typed-input) {
  border-color: var(--danger);
}

:where(.fsrs-md) {
  min-width: 0;
  font-family: inherit;
  font-size: 1em;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: normal;
}

:where(.fsrs-md--inline) {
  display: inline;
}

:where(.fsrs-md) .katex {
  font-size: 1.05em;
}

:where(.fsrs-md) .katex-display {
  padding: 2px 0;
  margin: 8px 0;
  overflow-x: auto;
  overflow-y: hidden;
}

:where(.fsrs-md--inline) .katex-display {
  display: inline-block;
  max-width: 100%;
  margin: 0;
}

:where(.fsrs-md) > :first-child {
  margin-top: 0;
}

:where(.fsrs-md) > :last-child {
  margin-bottom: 0;
}

:where(.fsrs-md) p {
  margin: 0 0 1.25em;
}

:where(.fsrs-md) h1 {
  margin: 1.6em 0 0.4em;
  font-size: 1.05em;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text-primary);
}

:where(.fsrs-md) h2 {
  margin: 1.6em 0 0.4em;
  font-size: 1.05em;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text-primary);
}

:where(.fsrs-md) h3 {
  margin: 1.6em 0 0.4em;
  font-size: 1.05em;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text-primary);
}

:where(.fsrs-md) h4 {
  margin: 1.6em 0 0.4em;
  font-size: 1.05em;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text-primary);
}

:where(.fsrs-md) h5 {
  margin: 1.6em 0 0.4em;
  font-size: 1.05em;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text-primary);
}

:where(.fsrs-md) h6 {
  margin: 1.6em 0 0.4em;
  font-size: 1.05em;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text-primary);
}

:where(.fsrs-md) ul {
  padding-left: 18px;
  margin: 0 0 1.25em;
}

:where(.fsrs-md) ol {
  padding-left: 18px;
  margin: 0 0 1.25em;
}

:where(.fsrs-md) li + li {
  margin-top: 0.4em;
}

:where(.fsrs-md) li > p {
  margin: 0;
}

:where(.fsrs-md) li > p + p {
  margin-top: 0.4em;
}

:where(.fsrs-md) a {
  color: var(--accent-text);
  text-decoration: underline;
}

:where(.fsrs-md) a.mediaLink {
  cursor: pointer;
}

:where(.fsrs-md) code {
  padding: 1px 4px;
  font-family: var(--font-mono);
  font-size: 0.92em;
  background: var(--surface-1);
  border-radius: 4px;
}

:where(.fsrs-md) pre {
  padding: 8px;
  margin: 0 0 8px;
  overflow-x: auto;
  background: var(--surface-1);
  border: 1px solid var(--border);
  border-radius: 6px;
}

:where(.fsrs-md) pre code {
  padding: 0;
  background: transparent;
}

:where(.fsrs-md) blockquote {
  padding-left: 8px;
  margin: 0 0 1.25em;
  color: var(--text-secondary);
  border-left: 2px solid var(--border-strong);
}

:where(.fsrs-table-scroll) {
  max-width: 100%;
  margin: 0 0 1.25em;
  overflow-x: auto;
}

:where(.fsrs-md) table {
  width: max-content;
  min-width: 100%;
  margin: 0;
  border-collapse: collapse;
}

:where(.fsrs-md) th {
  padding: 3px 5px;
  text-align: left;
  border: 1px solid var(--border);
}

:where(.fsrs-md) td {
  padding: 3px 5px;
  text-align: left;
  border: 1px solid var(--border);
}

:where(.fsrs-md) hr {
  margin: 8px 0;
  border: 0;
  border-top: 1px solid var(--border);
}

:where(.fsrs-md) img {
  max-width: 100%;
  height: auto;
  border-radius: 6px;
}

:where(.fsrs-md) mark {
  padding: 0 2px;
  color: var(--text-primary);
  background: var(--mark-yellow);
  border-radius: 2px;
}

:where(.fsrs-md) .c-red {
  color: var(--danger);
}

:where(.fsrs-md) .c-green {
  color: var(--success);
}

:where(.fsrs-md) .c-blue {
  color: var(--accent-text);
}

:where(.fsrs-md) .c-amber {
  color: var(--warning);
}

:where(.fsrs-md) .c-muted {
  color: var(--text-muted);
}

:where(.fsrs-md) .hl-yellow {
  background: var(--mark-yellow);
}

:where(.fsrs-md) .hl-green {
  background: var(--mark-green);
}

:where(.fsrs-md) .hl-blue {
  background: var(--mark-blue);
}

:where(.fsrs-md) .hl-red {
  background: var(--mark-red);
}

:where(.fsrs-md) .hl-orange {
  background: var(--mark-orange);
}

:where(.fsrs-md) .align-left {
  display: block;
  text-align: left;
}

:where(.fsrs-md) .align-center {
  display: block;
  text-align: center;
}

:where(.fsrs-md) .align-right {
  display: block;
  text-align: right;
}

:where(.fsrs-md) .align-justify {
  display: block;
  text-align: justify;
}

:where(.fsrs-image-fallback) {
  color: var(--text-muted);
  font-style: italic;
}
`;

/** Image Occlusion layout; appended after the content default. */
export const OCCLUSION_DEFAULT_CSS = `:where(.fsrs-occlusion) {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 100%;
}

:where(.fsrs-occlusion-header) {
  font-weight: 600;
  color: var(--text-primary);
}

:where(.fsrs-occlusion-viewport) {
  position: relative;
  display: block;
  width: 100%;
  max-width: 640px;
  line-height: 0;
  overflow: hidden;
}

:where(.fsrs-occlusion-image) {
  display: block;
  width: 100%;
  height: auto;
  border-radius: var(--radius-sm, 4px);
}

:where(.fsrs-occlusion-fallback) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 120px;
  min-height: 80px;
  padding: 12px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-sm, 4px);
  color: var(--text-muted);
  font-size: 0.85rem;
}

:where(.fsrs-occlusion-overlay) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

:where(.fsrs-occlusion-mask) {
  fill: var(--occlusion-mask, #ffeba2);
  stroke: #212121;
  stroke-width: 1px;
}

:where(.fsrs-occlusion-overlay) rect {
  vector-effect: non-scaling-stroke;
}

:where(.fsrs-occlusion-overlay) ellipse {
  vector-effect: non-scaling-stroke;
}

:where(.fsrs-occlusion-overlay) polygon {
  vector-effect: non-scaling-stroke;
}

:where(.fsrs-occlusion-overlay) polyline {
  vector-effect: non-scaling-stroke;
}

:where(.fsrs-occlusion-overlay) line {
  vector-effect: non-scaling-stroke;
}

:where(.fsrs-occlusion-overlay) circle {
  vector-effect: non-scaling-stroke;
}

:where(.fsrs-occlusion-annotation) {
  position: absolute;
  transform: translate(-50%, -50%);
  max-width: 90%;
  padding: 5px;
  background: #fff;
  color: #000;
  font-family: Arial, sans-serif;
  line-height: 1;
  white-space: pre-wrap;
  pointer-events: none;
}

:where(.fsrs-occlusion-toggle) {
  align-self: flex-start;
  padding: 2px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm, 4px);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}

:where(.fsrs-occlusion-toggle):hover {
  color: var(--text-primary);
  border-color: var(--border-strong);
}

:where(.fsrs-occlusion-extra) {
  color: var(--text-secondary);
}
`;

export const MAX_TEMPLATE_CSS = 20_000;

export function defaultCssFor(kind: string | null | undefined): string {
  if (kind === "image_occlusion") {
    return `${CONTENT_DEFAULT_CSS}\n\n${OCCLUSION_DEFAULT_CSS}`;
  }
  return CONTENT_DEFAULT_CSS;
}

/** Default first, then the template's own CSS, so the template wins ties. */
export function composeCardCss(
  templateCss: string | null | undefined,
  kind: string | null | undefined,
): string {
  const base = defaultCssFor(kind).trim();
  const own = (templateCss ?? "").trim();
  return own ? `${base}\n\n${own}` : base;
}

/**
 * Scoped stylesheet for one card surface. `scopeClass` is a bare CSS-module
 * class name (no leading dot).
 */
export function scopedCardCss(
  templateCss: string | null | undefined,
  kind: string | null | undefined,
  scopeClass: string | null | undefined,
): string {
  if (!scopeClass) {
    return "";
  }
  const scope = `.${scopeClass}`;
  try {
    return scopedCss(composeCardCss(templateCss, kind), scope);
  } catch {
    try {
      return scopedCss(defaultCssFor(kind), scope);
    } catch {
      return "";
    }
  }
}

interface NoteTypeLike {
  kind?: string | null;
  templates?: Array<{
    key?: string | null;
    render?: Record<string, unknown> | null;
  }>;
}

/** The render kind for a template, falling back to the note type's kind. */
export function cardKindFor(
  noteType: NoteTypeLike | null | undefined,
  templateKey: string | null | undefined,
): string {
  const templates = noteType?.templates ?? [];
  const template =
    templates.find((candidate) => candidate.key === templateKey) ??
    templates[0];
  return String(template?.render?.kind ?? noteType?.kind ?? "basic");
}
