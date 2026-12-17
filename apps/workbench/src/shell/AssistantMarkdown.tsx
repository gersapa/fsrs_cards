import { memo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const REMARK_PLUGINS = [remarkGfm];

/** Remote images must be absolute https URLs. */
function isSafeRemoteImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname !== "";
  } catch {
    return false;
  }
}

/**
 * Markdown images are shown inline when they point at an https URL; clicking
 * opens the full image in a new tab. If the image cannot load, or its URL is
 * not https, the model's alt text becomes a plain link so the target is not
 * lost.
 */
function AssistantImage({
  src,
  alt,
  title,
}: {
  src?: string;
  alt?: string;
  title?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safeSrc = src && isSafeRemoteImageUrl(src) ? src : null;
  const label = alt?.trim() || title?.trim() || "image";
  if (!safeSrc) {
    return <span data-assistant-image-fallback="true">[{label}]</span>;
  }
  if (failed) {
    return (
      <a href={safeSrc} target="_blank" rel="noreferrer noopener">
        {label}
      </a>
    );
  }
  return (
    <a href={safeSrc} target="_blank" rel="noreferrer noopener">
      <img
        src={safeSrc}
        alt={alt ?? ""}
        title={title ?? undefined}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </a>
  );
}

const COMPONENTS: Components = {
  a: ({ node: _node, ...props }) => (
    <a {...props} target="_blank" rel="noreferrer noopener" />
  ),
  img: ({ node: _node, src, alt, title }) => (
    <AssistantImage
      src={typeof src === "string" ? src : undefined}
      alt={alt ?? undefined}
      title={title ?? undefined}
    />
  ),
};

/**
 * Render an assistant response. react-markdown builds React elements from the
 * markdown (GFM tables, lists, code, images) and does not inject raw HTML, so
 * model output cannot execute scripts.
 *
 * Memoized because the composer re-renders the whole conversation on every
 * keystroke; the content string is stable, so previously sent replies are not
 * parsed again.
 */
export const AssistantMarkdown = memo(function AssistantMarkdown({
  content,
}: {
  content: string;
}) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
      {content}
    </ReactMarkdown>
  );
});
