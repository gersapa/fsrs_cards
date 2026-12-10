import "katex/dist/katex.min.css";

import {
  isValidElement,
  memo,
  useCallback,
  useContext,
  useMemo,
  useState,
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
import styles from "./CardMarkdown.module.css";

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
}: CardMarkdownProps) {
  const [viewer, setViewer] = useState<MediaViewerState | null>(null);
  const normalizedContent = useMemo(
    () => collapseDoubleBackslashMath(content),
    [content],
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

  const Wrapper = inline ? "span" : "div";
  return (
    <>
      <Wrapper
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
          rehypePlugins={[
            rehypeRaw,
            [rehypeSanitize, cardSanitizeSchema],
            [rehypeKatex, KATEX_OPTIONS],
          ]}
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
