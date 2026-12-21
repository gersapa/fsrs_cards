import "katex/dist/katex.min.css";

import {
  isValidElement,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentPropsWithoutRef,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math-extended";

import { createPlatformAdapter } from "../platform";
import { ownerDocumentOf } from "../shell/portalTarget";
import { mediaIdFromUrl } from "../media/mediaSource";
import { MediaEmbed, MediaEmbedLinkContext, MediaZoomFrame } from "../media/MediaEmbed";
import { MediaLinkViewer } from "../media/MediaLinkViewer";
import {
  CARD_INLINE_ELEMENTS_WITH_MATH,
  KATEX_OPTIONS,
  normalizeCardMath,
} from "./cardMath";
import {
  cardSanitizeSchema,
  cardUrlTransform,
  isLikelyImageLink,
  isSafeCardLinkUrl,
  isSafeImageUrl,
  isSafeLinkUrl,
} from "./cardMarkdownPolicy";
import {
  deleteInlineRange,
  insertInlineText,
  type InlineFormat,
  type InlineFormatState,
  type SourceRange,
} from "./inlineFormat";
import { caretOffsetAfterDelete } from "./inlineEditHistory";
import {
  clipRangeToRoot,
  isInlineIgnoredTarget,
  resolveInlineCaret,
  resolveInlineCaretAtOffset,
  resolveInlineCaretDeletion,
  resolveInlineCaretWordDeletion,
  resolveInlineSelection,
  type CardMarkdownFormatTarget,
  type CardMarkdownFormatting,
  type CaretHistoryRestore,
  type InlineCaretPoint,
} from "./inlineFormatSelection";
import { CaretMarker } from "./CaretMarker";
import { MermaidDiagram } from "./MermaidDiagram";
import { mermaidSourceFromPre } from "./mermaidCode";
import {
  buildNormalizedOffsetMap,
  rehypeSourceOffsets,
} from "./sourceOffsets";
import styles from "./CardMarkdown.module.css";

interface ActiveCaret {
  rect: {
    left: number;
    top: number;
    height: number;
  };
  /** Caret offset in the original `content` string. */
  contentOffset: number;
  point: InlineCaretPoint;
}

interface DraftContent {
  /** The `content` prop this optimistic draft was derived from. */
  source: string;
  value: string;
}

function normalizedOffsetsForOriginal(
  offsetMap: readonly number[],
  offset: number,
): number[] {
  const result: number[] = [];
  for (let index = 0; index < offsetMap.length; index += 1) {
    if (offsetMap[index] === offset) {
      result.push(index);
    }
  }
  return result;
}

type RehypePluginList = NonNullable<
  ComponentProps<typeof ReactMarkdown>["rehypePlugins"]
>;

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

export interface CardMarkdownProps {
  content: string;
  /** Choice rows and short inline runs: no paragraphs or block lists. */
  inline?: boolean;
  /**
   * Review back side only: library images get the zoom frame, hover badge,
   * and single-click affordance. Inline runs are always excluded.
   */
  zoomableImages?: boolean;
  className?: string;
  /** Test/embedding hook; defaults to the platform adapter. */
  onOpenLink?: (url: string) => void;
  /**
   * Optional inline formatting toolbar for rendered text. Omitted on plain
   * card rendering, so the default DOM stays unchanged.
   */
  formatting?: CardMarkdownFormatting;
}

type AnchorProps = ComponentPropsWithoutRef<"a"> & { node?: unknown };
type ImageProps = ComponentPropsWithoutRef<"img"> & { node?: unknown };
type PreProps = ComponentPropsWithoutRef<"pre"> & { node?: unknown };
type TableProps = ComponentPropsWithoutRef<"table"> & { node?: unknown };

function openExternal(url: string): void {
  if (!isSafeLinkUrl(url)) {
    return;
  }
  void createPlatformAdapter().openExternal(url);
}

/** The visible text of a rendered link, used for the viewer's title. */
function nodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(nodeText).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return nodeText(node.props.children);
  }
  return "";
}

interface MediaViewerState {
  mediaId: string;
  label: string;
  container: Element | null;
}

type AutoImageLinkProps = AnchorProps & {
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** Review back side: wrap the picture in the zoom frame and badge. */
  zoomable: boolean;
};

/**
 * A link that points straight at a remote picture renders as the picture; if
 * the host refuses the load, the original link comes back so the target is
 * never lost.
 */
function AutoImageLink({
  node: _node,
  href,
  children,
  onOpen,
  zoomable,
  ...props
}: AutoImageLinkProps) {
  const [failed, setFailed] = useState(false);
  const insideLink = useContext(MediaEmbedLinkContext);
  const { className, title, ...anchorProps } = props;
  if (!failed) {
    const image = (
      <img
        src={href}
        alt={nodeText(children) || "image"}
        title={title ?? undefined}
        className={className}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        data-link-image-src={href}
        onError={() => setFailed(true)}
      />
    );
    if (!zoomable || insideLink) {
      return image;
    }
    return <MediaZoomFrame>{image}</MediaZoomFrame>;
  }
  return (
    <a
      {...anchorProps}
      className={className}
      title={title}
      href={href}
      rel="noreferrer noopener"
      onClick={onOpen}
      onAuxClick={onOpen}
    >
      <MediaEmbedLinkContext.Provider value>
        {children}
      </MediaEmbedLinkContext.Provider>
    </a>
  );
}

/**
 * Renders card text as GFM Markdown plus a small sanitized HTML subset.
 * Raw HTML is parsed by rehype-raw and immediately reduced by rehype-sanitize;
 * the result is React elements, never an HTML string.
 */
export const CardMarkdown = memo(function CardMarkdown({
  content,
  inline = false,
  zoomableImages = false,
  className,
  onOpenLink,
  formatting,
}: CardMarkdownProps) {
  const [viewer, setViewer] = useState<MediaViewerState | null>(null);
  const [caret, setCaret] = useState<ActiveCaret | null>(null);
  const [draft, setDraft] = useState<DraftContent | null>(null);
  const pendingCaretRef = useRef<{ nextOffset: number } | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  const formattingBusyRef = useRef(false);
  const clearCaret = useCallback(() => {
    pendingCaretRef.current = null;
    setCaret(null);
  }, []);
  const displayContent =
    draft !== null && draft.source === content ? draft.value : content;
  const normalizedContent = useMemo(
    () => normalizeCardMath(displayContent),
    [displayContent],
  );
  const editable = formatting !== undefined && !inline;
  const offsetMap = useMemo(
    () =>
      editable && normalizedContent !== displayContent
        ? buildNormalizedOffsetMap(displayContent, normalizedContent)
        : null,
    [displayContent, editable, normalizedContent],
  );
  const editViewRef = useRef<{
    content: string;
    displayContent: string;
    offsetMap: number[] | null;
    caret: ActiveCaret | null;
  }>({ content, displayContent, offsetMap, caret });
  editViewRef.current = { content, displayContent, offsetMap, caret };
  const openMedia = useCallback(
    (mediaId: string, label: string, container: Element | null) => {
      setViewer({ mediaId, label, container });
    },
    [],
  );
  const openRenderedLink = useCallback(
    (href: string) => {
      if (onOpenLink) {
        onOpenLink(href);
      } else {
        openExternal(href);
      }
    },
    [onOpenLink],
  );

  const components = useMemo<Components>(() => {
    const result: Components = {
      a: ({ node: _node, href, children, ...props }: AnchorProps) => {
        const mediaId = href ? mediaIdFromUrl(href) : null;
        if (mediaId !== null) {
          const openMediaLink = (event: MouseEvent<HTMLAnchorElement>) => {
            event.preventDefault();
            event.stopPropagation();
            openMedia(mediaId, nodeText(children), event.currentTarget);
          };
          return (
            <a
              {...props}
              href={href}
              className={[styles.mediaLink, props.className]
                .filter(Boolean)
                .join(" ")}
              title={props.title ?? "Open the linked media"}
              onClick={openMediaLink}
              onAuxClick={openMediaLink}
            >
              <MediaEmbedLinkContext.Provider value>
                {children}
              </MediaEmbedLinkContext.Provider>
            </a>
          );
        }
        if (!href || !isSafeCardLinkUrl(href)) {
          return <>{children}</>;
        }
        const open = (event: MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault();
          event.stopPropagation();
          openRenderedLink(href);
        };
        if (isLikelyImageLink(href)) {
          return (
            <AutoImageLink
              {...props}
              href={href}
              onOpen={open}
              zoomable={zoomableImages && !inline}
            >
              {children}
            </AutoImageLink>
          );
        }
        return (
          <a
            {...props}
            href={href}
            rel="noreferrer noopener"
            onClick={open}
            onAuxClick={open}
          >
            <MediaEmbedLinkContext.Provider value>
              {children}
            </MediaEmbedLinkContext.Provider>
          </a>
        );
      },
      pre: ({ node, children, ...props }: PreProps) => {
        if (!inline) {
          const source = mermaidSourceFromPre(node);
          if (source !== null) {
            return (
              <MermaidDiagram
                source={source}
                onOpenLink={openRenderedLink}
              />
            );
          }
        }
        return <pre {...props}>{children}</pre>;
      },
      table: ({ node: _node, children, ...props }: TableProps) => (
        <div
          className={[styles.tableScroll, "fsrs-table-scroll"].join(" ")}
          data-testid="card-table-scroll"
        >
          <table {...props}>{children}</table>
        </div>
      ),
      img: ({ node: _node, src, alt, title, ...props }: ImageProps) => {
        const mediaId = src ? mediaIdFromUrl(src) : null;
        if (mediaId !== null) {
          return (
            <MediaEmbed
              mediaId={mediaId}
              alt={alt ?? ""}
              title={title ?? undefined}
              fallbackClassName={styles.imageFallback}
              zoomable={zoomableImages && !inline}
            />
          );
        }
        if (!src || !isSafeImageUrl(src)) {
          return (
            <span
              className={[styles.imageFallback, "fsrs-image-fallback"].join(
                " ",
              )}
            >
              [{alt || "image"}]
            </span>
          );
        }
        return (
          <img
            {...props}
            src={src}
            alt={alt ?? ""}
            title={title ?? undefined}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        );
      },
    };
    if (inline) {
      result.p = "span";
    }
    return result;
  }, [inline, openMedia, openRenderedLink, zoomableImages]);

  const setRoot = useCallback((node: HTMLElement | null) => {
    rootRef.current = node;
  }, []);

  const resolveRange = useCallback(
    (
      range: Range,
    ): {
      menu: {
        start: number;
        end: number;
        active: InlineFormatState;
        rect: DOMRect;
        target: CardMarkdownFormatTarget;
      };
      text: string;
    } | null => {
      const root = rootRef.current;
      if (!editable || formatting === undefined || root === null) {
        return null;
      }
      const scoped = clipRangeToRoot(root, range);
      if (scoped === null) {
        return null;
      }
      const resolved = resolveInlineSelection(root, scoped);
      if (resolved === null) {
        return null;
      }
      const start = offsetMap
        ? (offsetMap[resolved.start] ?? displayContent.length)
        : resolved.start;
      const end = offsetMap
        ? (offsetMap[resolved.end] ?? displayContent.length)
        : resolved.end;
      if (end <= start) {
        return null;
      }
      const target = formatting.resolve({
        content: displayContent,
        start,
        end,
      });
      if (target === null) {
        return null;
      }
      return {
        menu: {
          start,
          end,
          active: resolved.active,
          rect: resolved.rect,
          target,
        },
        text: scoped.toString(),
      };
    },
    [displayContent, editable, formatting, offsetMap],
  );

  const applyResolvedFormat = useCallback(
    async (
      menu: {
        start: number;
        end: number;
        active: InlineFormatState;
        rect: DOMRect;
        target: CardMarkdownFormatTarget;
      },
      format: InlineFormat,
    ) => {
      if (formattingBusyRef.current) {
        return;
      }
      formattingBusyRef.current = true;
      try {
        await menu.target.apply(format, menu.active);
      } catch {
        // The owning surface reports save failures through its own error UI.
      } finally {
        formattingBusyRef.current = false;
      }
    },
    [],
  );

  const applyResolvedReplacement = useCallback(
    async (
      menu: {
        start: number;
        end: number;
        active: InlineFormatState;
        rect: DOMRect;
        target: CardMarkdownFormatTarget;
      },
      text: string,
    ) => {
      if (formattingBusyRef.current) {
        return;
      }
      formattingBusyRef.current = true;
      try {
        await menu.target.replace(text);
      } catch {
        // The owning surface reports save failures through its own error UI.
      } finally {
        formattingBusyRef.current = false;
      }
    },
    [],
  );

  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const root = rootRef.current;
      if (!editable || root === null || formatting === undefined) {
        return;
      }
      if (isInlineIgnoredTarget(event.target, root)) {
        return;
      }
      const doc = ownerDocumentOf(root);
      const selection = doc.getSelection();
      if (
        selection !== null &&
        !selection.isCollapsed &&
        selection.rangeCount > 0
      ) {
        const host = formatting.onSelectionContextMenu;
        if (host === undefined) {
          return;
        }
        const range = selection.getRangeAt(0);
        const resolved = resolveRange(range);
        if (resolved === null) {
          return;
        }
        clearCaret();
        const handled = host({
          x: event.clientX,
          y: event.clientY,
          text: resolved.text,
          rect: resolved.menu.rect,
          active: resolved.menu.active,
          apply: (format) => applyResolvedFormat(resolved.menu, format),
          replace: (text) => applyResolvedReplacement(resolved.menu, text),
        });
        if (handled) {
          pendingCaretRef.current = null;
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      const resolveCaret = formatting.resolveCaret;
      const host = formatting.onCaretRequest;
      if (resolveCaret === undefined || host === undefined) {
        return;
      }
      const resolved = resolveInlineCaret(root, event.clientX, event.clientY);
      if (resolved === null) {
        return;
      }
      const offset = offsetMap
        ? (offsetMap[resolved.offset] ?? displayContent.length)
        : resolved.offset;
      const target = resolveCaret({ content: displayContent, offset });
      if (target === null) {
        return;
      }
      const handled = host({
        x: resolved.rect.left,
        y: resolved.rect.top + resolved.rect.height + 4,
        target,
      });
      if (handled) {
        pendingCaretRef.current = null;
        setCaret({
          rect: resolved.rect,
          contentOffset: offset,
          point: resolved.point,
        });
        event.preventDefault();
        event.stopPropagation();
      }
    },
    [
      applyResolvedFormat,
      applyResolvedReplacement,
      clearCaret,
      displayContent,
      editable,
      formatting,
      offsetMap,
      resolveRange,
    ],
  );

  const handleClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const root = rootRef.current;
      const resolveCaret = formatting?.resolveCaret;
      if (!editable || root === null || resolveCaret === undefined) {
        return;
      }
      if (isInlineIgnoredTarget(event.target, root)) {
        clearCaret();
        return;
      }
      const doc = ownerDocumentOf(root);
      const selection = doc.getSelection();
      if (selection !== null && !selection.isCollapsed) {
        clearCaret();
        return;
      }
      if (
        event.button !== 0 ||
        event.detail > 1 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return;
      }
      const resolved = resolveInlineCaret(root, event.clientX, event.clientY);
      if (resolved === null) {
        clearCaret();
        return;
      }
      const offset = offsetMap
        ? (offsetMap[resolved.offset] ?? displayContent.length)
        : resolved.offset;
      if (resolveCaret({ content: displayContent, offset }) === null) {
        clearCaret();
        return;
      }
      pendingCaretRef.current = null;
      setCaret({
        rect: resolved.rect,
        contentOffset: offset,
        point: resolved.point,
      });
      event.preventDefault();
    },
    [clearCaret, displayContent, editable, formatting, offsetMap],
  );

  // Reconcile the optimistic draft once the owning surface refreshes the prop.
  useEffect(() => {
    if (draft !== null && draft.source !== content) {
      setDraft(null);
    }
  }, [content, draft]);

  useIsomorphicLayoutEffect(() => {
    const pending = pendingCaretRef.current;
    pendingCaretRef.current = null;
    if (pending === null) {
      setCaret(null);
      return;
    }
    const root = rootRef.current;
    if (root === null) {
      setCaret(null);
      return;
    }
    const candidates = offsetMap
      ? normalizedOffsetsForOriginal(offsetMap, pending.nextOffset)
      : [pending.nextOffset];
    for (const candidate of candidates) {
      const restored = resolveInlineCaretAtOffset(root, candidate);
      if (restored === null) {
        continue;
      }
      const contentOffset = offsetMap
        ? (offsetMap[restored.offset] ?? pending.nextOffset)
        : restored.offset;
      setCaret({
        rect: restored.rect,
        contentOffset,
        point: restored.point,
      });
      return;
    }
    setCaret(null);
  }, [displayContent, offsetMap]);

  useEffect(() => {
    if (caret === null || !editable || formatting === undefined) {
      return;
    }
    const root = rootRef.current;
    if (root === null) {
      return;
    }
    const doc = ownerDocumentOf(root);
    const applyDraft = (nextContent: string, nextOffset: number) => {
      const view = editViewRef.current;
      pendingCaretRef.current = { nextOffset };
      const nextNormalized = normalizeCardMath(nextContent);
      const nextMap =
        editable && nextNormalized !== nextContent
          ? buildNormalizedOffsetMap(nextContent, nextNormalized)
          : null;
      flushSync(() => {
        setDraft({ source: view.content, value: nextContent });
      });
      const after = editViewRef.current;
      if (after.caret !== null) {
        editViewRef.current = {
          ...after,
          displayContent: nextContent,
          offsetMap: nextMap,
          caret: { ...after.caret, contentOffset: nextOffset },
        };
      }
    };
    const currentTarget = (active: ActiveCaret) => {
      const resolveCaret = formatting.resolveCaret;
      if (resolveCaret === undefined) {
        return null;
      }
      if (!root.contains(active.point.node)) {
        clearCaret();
        return null;
      }
      const view = editViewRef.current;
      const target = resolveCaret({
        content: view.displayContent,
        offset: active.contentOffset,
      });
      if (target === null) {
        clearCaret();
        return null;
      }
      return target;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }
      const key = event.key;
      const isEscape = key === "Escape";
      if (doc.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      const eventElement =
        event.target instanceof Element ? event.target : null;
      if (
        !isEscape &&
        eventElement?.closest(
          'input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"]',
        )
      ) {
        return;
      }
      if (isEscape) {
        const menuOpen = doc.querySelector("[data-context-menu]") !== null;
        clearCaret();
        if (!menuOpen) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (doc.querySelector("[data-context-menu]") !== null) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const lower = key.toLowerCase();
      const historyKey =
        mod && !event.altKey && (lower === "z" || lower === "y");
      if (historyKey) {
        const isUndo = !event.shiftKey && lower === "z";
        const isRedo =
          (event.shiftKey && lower === "z") ||
          (!event.shiftKey && lower === "y");
        if (!isUndo && !isRedo) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) {
          return;
        }
        const active = editViewRef.current.caret;
        if (active === null) {
          return;
        }
        const target = currentTarget(active);
        if (target === null) {
          return;
        }
        const restore: CaretHistoryRestore | null = isUndo
          ? (target.undo?.() ?? null)
          : (target.redo?.() ?? null);
        if (restore === null) {
          return;
        }
        if (restore.content !== null) {
          const view = editViewRef.current;
          const nextOffset = Math.max(
            0,
            Math.min(
              restore.content.length,
              restore.offset ??
                Math.min(active.contentOffset, restore.content.length),
            ),
          );
          pendingCaretRef.current = { nextOffset };
          const restored = restore.content;
          const nextNormalized = normalizeCardMath(restored);
          const nextMap =
            editable && nextNormalized !== restored
              ? buildNormalizedOffsetMap(restored, nextNormalized)
              : null;
          flushSync(() => {
            setDraft({ source: view.content, value: restored });
          });
          const after = editViewRef.current;
          if (after.caret !== null) {
            editViewRef.current = {
              ...after,
              displayContent: restored,
              offsetMap: nextMap,
              caret: { ...after.caret, contentOffset: nextOffset },
            };
          }
        } else {
          setDraft(null);
          pendingCaretRef.current =
            restore.offset === null ? null : { nextOffset: restore.offset };
          if (restore.offset === null) {
            setCaret(null);
          }
        }
        return;
      }
      if (event.altKey) {
        return;
      }
      const isBackspace = key === "Backspace";
      const isDelete = key === "Delete";
      if (mod) {
        if ((!isBackspace && !isDelete) || event.shiftKey) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const view = editViewRef.current;
        const active = view.caret;
        if (active === null) {
          return;
        }
        const target = currentTarget(active);
        if (target === null) {
          return;
        }
        const normalizedRange = resolveInlineCaretWordDeletion(
          root,
          active.point,
          isBackspace ? "backspace" : "delete",
        );
        if (normalizedRange === null) {
          return;
        }
        const map = view.offsetMap;
        const start = map
          ? (map[normalizedRange.start] ?? view.displayContent.length)
          : normalizedRange.start;
        const end = map
          ? (map[normalizedRange.end] ?? view.displayContent.length)
          : normalizedRange.end;
        if (end <= start) {
          return;
        }
        const nextContent = deleteInlineRange(view.displayContent, {
          start,
          end,
        });
        if (nextContent === null || target.deleteWord === undefined) {
          return;
        }
        if (!target.deleteWord({ start, end })) {
          return;
        }
        applyDraft(
          nextContent,
          caretOffsetAfterDelete(active.contentOffset, start, end),
        );
        return;
      }
      if (isBackspace || isDelete) {
        if (event.shiftKey) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const view = editViewRef.current;
        const active = view.caret;
        if (active === null) {
          return;
        }
        const target = currentTarget(active);
        if (target === null) {
          return;
        }
        const normalizedRange = resolveInlineCaretDeletion(
          root,
          active.point,
          isBackspace ? "backspace" : "delete",
        );
        if (normalizedRange === null) {
          return;
        }
        const map = view.offsetMap;
        const start = map
          ? (map[normalizedRange.start] ?? view.displayContent.length)
          : normalizedRange.start;
        const end = map
          ? (map[normalizedRange.end] ?? view.displayContent.length)
          : normalizedRange.end;
        if (end <= start) {
          return;
        }
        const nextContent = deleteInlineRange(view.displayContent, {
          start,
          end,
        });
        if (nextContent === null) {
          return;
        }
        if (!target.delete({ start, end }, isBackspace ? "backspace" : "delete")) {
          return;
        }
        applyDraft(
          nextContent,
          caretOffsetAfterDelete(active.contentOffset, start, end),
        );
        return;
      }
      if (key.length !== 1) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const view = editViewRef.current;
      const active = view.caret;
      if (active === null) {
        return;
      }
      const target = currentTarget(active);
      if (target === null) {
        return;
      }
      const nextContent = insertInlineText(
        view.displayContent,
        active.contentOffset,
        key,
      );
      if (nextContent === null) {
        return;
      }
      const accepted = target.type ? target.type(key) : target.insert(key);
      if (!accepted) {
        return;
      }
      applyDraft(nextContent, active.contentOffset + key.length);
    };
    doc.addEventListener("keydown", onKeyDown, true);
    return () => doc.removeEventListener("keydown", onKeyDown, true);
  }, [
    caret,
    clearCaret,
    content,
    displayContent,
    editable,
    formatting,
    offsetMap,
  ]);

  useEffect(() => {
    if (caret === null) {
      return;
    }
    const root = rootRef.current;
    if (root === null) {
      return;
    }
    const doc = ownerDocumentOf(root);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target !== null && typeof target === "object") {
        const node = target as Node;
        if (typeof node.nodeType === "number" && root.contains(node)) {
          return;
        }
        const element = target as Element;
        if (
          typeof element.closest === "function" &&
          element.closest("[data-context-menu]") !== null
        ) {
          return;
        }
      }
      clearCaret();
    };
    doc.addEventListener("pointerdown", onPointerDown, true);
    return () => doc.removeEventListener("pointerdown", onPointerDown, true);
  }, [caret, clearCaret]);

  const rehypePlugins = useMemo<RehypePluginList>(() => {
    const list = [
      rehypeRaw,
      [rehypeSanitize, cardSanitizeSchema],
      [rehypeKatex, KATEX_OPTIONS],
    ] as RehypePluginList;
    if (editable) {
      list.push([rehypeSourceOffsets, { source: normalizedContent }]);
    }
    return list;
  }, [editable, normalizedContent]);

  const Wrapper = inline ? "span" : "div";
  return (
    <>
      <Wrapper
        ref={setRoot}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className={[
          styles.root,
          "fsrs-md",
          inline ? styles.inline : "",
          inline ? "fsrs-md--inline" : "",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <ReactMarkdown
          remarkPlugins={[
            [
              remarkMath,
              { backslashDelimiters: true, singleDollarTextMath: false },
            ],
            remarkGfm,
            remarkBreaks,
          ]}
          rehypePlugins={rehypePlugins}
          urlTransform={cardUrlTransform}
          allowedElements={
            inline ? CARD_INLINE_ELEMENTS_WITH_MATH : undefined
          }
          unwrapDisallowed={inline || undefined}
          components={components}
        >
          {normalizedContent}
        </ReactMarkdown>
      </Wrapper>
      {caret !== null && rootRef.current !== null ? (
        <CaretMarker
          rect={caret.rect}
          container={rootRef.current}
          layerZIndex={formatting?.caretLayerZIndex}
        />
      ) : null}
      {viewer !== null ? (
        <MediaLinkViewer
          mediaId={viewer.mediaId}
          label={viewer.label}
          container={viewer.container}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </>
  );
});
