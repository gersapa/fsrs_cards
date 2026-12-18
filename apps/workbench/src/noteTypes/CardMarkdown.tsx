import "katex/dist/katex.min.css";

import {
  isValidElement,
  memo,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentPropsWithoutRef,
  type MouseEvent,
  type ReactNode,
} from "react";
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
  collapseDoubleBackslashMath,
} from "./cardMath";
import {
  cardSanitizeSchema,
  cardUrlTransform,
  isLikelyImageLink,
  isSafeCardLinkUrl,
  isSafeImageUrl,
  isSafeLinkUrl,
} from "./cardMarkdownPolicy";
import type { InlineFormat, InlineFormatState } from "./inlineFormat";
import {
  clipRangeToRoot,
  isInlineIgnoredTarget,
  resolveInlineCaret,
  resolveInlineSelection,
  type CardMarkdownFormatTarget,
  type CardMarkdownFormatting,
} from "./inlineFormatSelection";
import {
  buildNormalizedOffsetMap,
  rehypeSourceOffsets,
} from "./sourceOffsets";
import styles from "./CardMarkdown.module.css";

type RehypePluginList = NonNullable<
  ComponentProps<typeof ReactMarkdown>["rehypePlugins"]
>;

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
  const rootRef = useRef<HTMLElement | null>(null);
  const formattingBusyRef = useRef(false);
  const normalizedContent = useMemo(
    () => collapseDoubleBackslashMath(content),
    [content],
  );
  const editable = formatting !== undefined && !inline;
  const offsetMap = useMemo(
    () =>
      editable && normalizedContent !== content
        ? buildNormalizedOffsetMap(content, normalizedContent)
        : null,
    [content, editable, normalizedContent],
  );
  const openMedia = useCallback(
    (mediaId: string, label: string, container: Element | null) => {
      setViewer({ mediaId, label, container });
    },
    [],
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
          if (onOpenLink) {
            onOpenLink(href);
          } else {
            openExternal(href);
          }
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
  }, [inline, onOpenLink, openMedia, zoomableImages]);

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
        ? (offsetMap[resolved.start] ?? content.length)
        : resolved.start;
      const end = offsetMap
        ? (offsetMap[resolved.end] ?? content.length)
        : resolved.end;
      if (end <= start) {
        return null;
      }
      const target = formatting.resolve({ content, start, end });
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
    [content, editable, formatting, offsetMap],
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
      const host = formatting?.onSelectionContextMenu;
      if (!editable || root === null || host === undefined) {
        return;
      }
      const doc = ownerDocumentOf(root);
      const selection = doc.getSelection();
      if (
        selection === null ||
        selection.isCollapsed ||
        selection.rangeCount === 0
      ) {
        return;
      }
      const range = selection.getRangeAt(0);
      const resolved = resolveRange(range);
      if (resolved === null) {
        return;
      }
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
        event.preventDefault();
        event.stopPropagation();
      }
    },
    [applyResolvedFormat, applyResolvedReplacement, editable, formatting, resolveRange],
  );

  const handleClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const root = rootRef.current;
      const resolveCaret = formatting?.resolveCaret;
      const host = formatting?.onCaretRequest;
      if (
        !editable ||
        root === null ||
        resolveCaret === undefined ||
        host === undefined ||
        event.button !== 0 ||
        event.detail > 1 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        isInlineIgnoredTarget(event.target, root)
      ) {
        return;
      }
      const doc = ownerDocumentOf(root);
      const selection = doc.getSelection();
      if (selection !== null && !selection.isCollapsed) {
        return;
      }
      const resolved = resolveInlineCaret(root, event.clientX, event.clientY);
      if (resolved === null) {
        return;
      }
      const offset = offsetMap
        ? (offsetMap[resolved.offset] ?? content.length)
        : resolved.offset;
      const target = resolveCaret({ content, offset });
      if (target === null) {
        return;
      }
      const handled = host({
        x: resolved.rect.left,
        y: resolved.rect.top + resolved.rect.height + 4,
        rect: resolved.rect,
        target,
      });
      if (handled) {
        event.preventDefault();
      }
    },
    [content, editable, formatting, offsetMap],
  );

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
