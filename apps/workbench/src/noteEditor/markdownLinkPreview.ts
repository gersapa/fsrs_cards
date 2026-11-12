/** CodeMirror decorations and key handling for rendered inline links. */

import {
  EditorState,
  Prec,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

import { mediaIdFromUrl } from "../media/mediaSource";
import { isSafeLinkUrl } from "../noteTypes/cardMarkdownPolicy";
import {
  backspaceDeletion,
  deleteKeyDeletion,
  displayLabel,
  expandSelectionDeletion,
  findMarkdownLinks,
  linkAtPoint,
  type LinkRange,
} from "./markdownLinks";

const linkLabel = Decoration.mark({ class: "cm-md-link-label" });
const hiddenSyntax = Decoration.replace({});

class LinkPreviewPlugin {
  decorations: DecorationSet;

  constructor(view: EditorView) {
    this.decorations = buildDecorations(view);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.selectionSet || update.viewportChanged) {
      this.decorations = buildDecorations(update.view);
    }
  }
}

function buildDecorations(view: EditorView): DecorationSet {
  const ranges: ReturnType<typeof hiddenSyntax.range>[] = [];
  for (const link of findMarkdownLinks(view.state.doc.toString())) {
    if (link.isImage) {
      continue;
    }
    ranges.push(hiddenSyntax.range(link.from, link.labelFrom));
    ranges.push(linkLabel.range(link.labelFrom, link.labelTo));
    ranges.push(hiddenSyntax.range(link.labelTo, link.to));
  }
  return Decoration.set(ranges, true);
}

const linkPreviewPlugin = ViewPlugin.fromClass(LinkPreviewPlugin, {
  decorations: (plugin) => plugin.decorations,
});

function deleteRange(view: EditorView, range: LinkRange | null): boolean {
  if (range === null) {
    return false;
  }
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: "" },
    selection: { anchor: range.from },
  });
  return true;
}

function linkBoundary(view: EditorView, key: "Backspace" | "Delete"): boolean {
  const links = findMarkdownLinks(view.state.doc.toString());
  const selection = view.state.selection.main;
  if (!selection.empty) {
    return deleteRange(
      view,
      expandSelectionDeletion(links, selection.from, selection.to),
    );
  }

  const position = selection.head;
  if (key === "Backspace") {
    const outer = backspaceDeletion(links, position);
    if (outer !== null) {
      return deleteRange(view, outer);
    }
    // The caret is just after the hidden "["; step before the whole link.
    const atLabelStart = links.find(
      (link) => !link.isImage && link.labelFrom === position,
    );
    if (atLabelStart !== undefined) {
      view.dispatch({ selection: { anchor: atLabelStart.from } });
      return true;
    }
    return false;
  }

  const outer = deleteKeyDeletion(links, position);
  if (outer !== null) {
    return deleteRange(view, outer);
  }
  // The caret is just before the hidden "]"; step after the whole link.
  const atLabelEnd = links.find(
    (link) => !link.isImage && link.labelTo === position,
  );
  if (atLabelEnd !== undefined) {
    view.dispatch({ selection: { anchor: atLabelEnd.to } });
    return true;
  }
  return false;
}

export interface LinkPreviewCallbacks {
  onOpenMediaLink(mediaId: string, label: string): void;
  onOpenExternalLink?(url: string): void;
}

/**
 * Link decorations and the edits that keep them whole. The text itself is
 * never rewritten: only the bracket/URL ranges are hidden in the view.
 */
export function linkPreviewExtensions(
  callbacks: LinkPreviewCallbacks,
): Extension {
  return [
    linkPreviewPlugin,
    Prec.highest(
      keymap.of([
        { key: "Backspace", run: (view) => linkBoundary(view, "Backspace") },
        { key: "Delete", run: (view) => linkBoundary(view, "Delete") },
        {
          key: "Mod-Backspace",
          run: (view) => linkBoundary(view, "Backspace"),
        },
        { key: "Mod-Delete", run: (view) => linkBoundary(view, "Delete") },
      ]),
    ),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        if (!(event.ctrlKey || event.metaKey) || event.button !== 0) {
          return false;
        }
        const position = view.posAtCoords({
          x: event.clientX,
          y: event.clientY,
        });
        if (position === null) {
          return false;
        }
        const link = linkAtPoint(
          findMarkdownLinks(view.state.doc.toString()),
          position,
        );
        if (link === null) {
          return false;
        }
        const mediaId = mediaIdFromUrl(link.target);
        if (mediaId !== null) {
          callbacks.onOpenMediaLink(mediaId, displayLabel(link.label));
          event.preventDefault();
          return true;
        }
        if (callbacks.onOpenExternalLink && isSafeLinkUrl(link.target)) {
          callbacks.onOpenExternalLink(link.target);
          event.preventDefault();
          return true;
        }
        return false;
      },
    }),
    EditorState.transactionFilter.of((transaction) => {
      if (!transaction.docChanged) {
        return transaction;
      }
      const emptyLinks = findMarkdownLinks(transaction.newDoc.toString(), {
        allowEmptyLabel: true,
      }).filter((link) => !link.isImage && link.label.trim() === "");
      if (emptyLinks.length === 0) {
        return transaction;
      }
      return [
        transaction,
        {
          changes: emptyLinks.map((link) => ({
            from: link.from,
            to: link.to,
            insert: "",
          })),
          sequential: true,
        },
      ];
    }),
  ];
}
