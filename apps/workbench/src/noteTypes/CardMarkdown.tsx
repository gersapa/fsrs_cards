import {
  memo,
  useMemo,
  type ComponentPropsWithoutRef,
  type MouseEvent,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

import { createPlatformAdapter } from "../platform";
import { mediaIdFromUrl } from "../media/mediaSource";
import { MediaImage } from "../media/MediaImage";
import {
  CARD_INLINE_ELEMENTS,
  cardSanitizeSchema,
  cardUrlTransform,
  isSafeImageUrl,
  isSafeLinkUrl,
} from "./cardMarkdownPolicy";
import styles from "./CardMarkdown.module.css";

export interface CardMarkdownProps {
  content: string;
  /** Choice rows and short inline runs: no paragraphs or block lists. */
  inline?: boolean;
  className?: string;
  /** Test/embedding hook; defaults to the platform adapter. */
  onOpenLink?: (url: string) => void;
}

type AnchorProps = ComponentPropsWithoutRef<"a"> & { node?: unknown };
type ImageProps = ComponentPropsWithoutRef<"img"> & { node?: unknown };

function openExternal(url: string): void {
  if (!isSafeLinkUrl(url)) {
    return;
  }
  void createPlatformAdapter().openExternal(url);
}

/**
 * Renders card text as GFM Markdown plus a small sanitized HTML subset.
 * Raw HTML is parsed by rehype-raw and immediately reduced by rehype-sanitize;
 * the result is React elements, never an HTML string.
 */
export const CardMarkdown = memo(function CardMarkdown({
  content,
  inline = false,
  className,
  onOpenLink,
}: CardMarkdownProps) {
  const components = useMemo<Components>(() => {
    const result: Components = {
      a: ({ node: _node, href, children, ...props }: AnchorProps) => {
        if (!href || !isSafeLinkUrl(href)) {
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
        return (
          <a
            {...props}
            href={href}
            rel="noreferrer noopener"
            onClick={open}
            onAuxClick={open}
          >
            {children}
          </a>
        );
      },
      img: ({ node: _node, src, alt, title, ...props }: ImageProps) => {
        const mediaId = src ? mediaIdFromUrl(src) : null;
        if (mediaId !== null) {
          return (
            <MediaImage
              mediaId={mediaId}
              alt={alt ?? ""}
              title={title ?? undefined}
              fallbackClassName={styles.imageFallback}
            />
          );
        }
        if (!src || !isSafeImageUrl(src)) {
          return (
            <span className={styles.imageFallback}>[{alt || "image"}]</span>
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
  }, [inline, onOpenLink]);

  const Wrapper = inline ? "span" : "div";
  return (
    <Wrapper
      className={[styles.root, inline ? styles.inline : "", className]
        .filter(Boolean)
        .join(" ")}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, cardSanitizeSchema]]}
        urlTransform={cardUrlTransform}
        allowedElements={inline ? CARD_INLINE_ELEMENTS : undefined}
        unwrapDisallowed={inline || undefined}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </Wrapper>
  );
});
