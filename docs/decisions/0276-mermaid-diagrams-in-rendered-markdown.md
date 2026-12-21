---
title: "0276 — Mermaid diagrams in rendered Markdown"
summary: "Fenced mermaid code blocks render as SVG diagrams in every CardMarkdown surface through a lazy, strict-security Mermaid v13 renderer; invalid diagrams fall back to code."
status: "Accepted"
date: "2026-12-20"
---

# 0276 — Mermaid diagrams in rendered Markdown

- **Status:** Accepted
- **Date:** 2026-12-20
- **Related:** ADR 0058 (transcript Markdown and the sanitized HTML subset), ADR 0242
  (KaTeX math), ADR 0250 (image links), ADR 0265 (inline selection formatting).

## Context

Learners write study material as Markdown in notes and documents, and paste
flowchart, sequence, and pathway diagrams as `mermaid` fenced code blocks. The
workbench rendered GFM, a sanitized HTML subset, and KaTeX math, but showed
Mermaid fences as plain code on the Documents preview, the note editor's live and
floating previews, and Review/repetitions. Every one of those surfaces renders
through `CardMarkdown`, so diagram support needs one shared renderer there.

## Decision

- **One shared rendering path in `CardMarkdown`.** A `pre` block whose `code`
  child carries `language-mermaid` is passed to a dedicated `MermaidDiagram`
  component in block (non-inline) renders. Because Documents Preview, the note
  editor preview and Preview window, Review/repetitions, trail peeks, Quick Find,
  and the card preview window all use `CardMarkdown`, each gains diagrams without
  a per-panel renderer. The raw Markdown source editors (`MarkdownFieldEditor`
  and the note editor fields) keep the fence verbatim; stored and exported values
  are unchanged.
- **Mermaid v13 is a bundled, lazy dependency.** It renders without a browser DOM
  and has no runtime network or CDN dependency, matching the local-first desktop
  app. The `import("mermaid")` runs only when a Mermaid block mounts, so the main
  workbench bundle does not pay its cost when no diagram is present.
- **Strict security is non-negotiable.** Rendering passes
  `securityLevel: "strict"`; Mermaid's SVG allowlist and URL policy drop scripts,
  event handlers, unsafe URL schemes, and HTML label extensions, and diagram
  directives cannot raise the level (`%%{init: ...}%%` cannot switch to `loose`).
  Links that survive (http, https, mailto) never navigate the webview: click and
  aux-click are intercepted and routed through the same platform `openExternal`
  path as card links. Diagrams stay inside the sanitized `CardMarkdown` tree;
  raw HTML in a field is still stripped before Mermaid sees it.
- **Theme-aware, with the source preserved as fallback.** Each diagram renders
  with Mermaid's light or dark theme according to the containing document's
  `data-theme-tone` and re-renders when the theme changes. While loading, on the
  server, and when the source cannot be parsed, the original fenced code block
  remains visible, with a short error line on parse failure; editing an invalid
  diagram never loses text.
- **No backend, schema, API, client-contract, scheduler, or storage changes.**

## Consequences

- Mermaid fences in existing notes and documents render without a migration.
- Diagrams are accessible vector SVG (with labels as text) and scale to the
  card/document measure, scrolling horizontally when wider than the pane.
- A diagram is still edit-in-place as Markdown in the source editor; inline
  formatting/caret handles ignore the rendered diagram like code, math, and
  media, and diagram link clicks use the existing external-browser path.
- Adding a diagram type is a Mermaid library upgrade only; the workbench does not
  parse or lay out diagrams itself.
