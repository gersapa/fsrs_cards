import { useEffect, useRef, useState } from "react";
import type { MediaKind } from "@fsrs-cards/api-client";

import { MediaImage } from "./MediaImage";
import { MediaKindIcon } from "./MediaKindIcon";
import { useMediaContext } from "./MediaContext";
import { thumbnailSize } from "./thumbnailMath";
import { videoPoster } from "./videoThumbnail";
import styles from "./MediaThumbnail.module.css";

export interface MediaThumbnailProps {
  mediaId: string;
  kind?: MediaKind;
  alt?: string;
  className?: string;
  maxEdge?: number;
}

async function makeThumbnail(blob: Blob, maxEdge: number): Promise<Blob> {
  if (typeof globalThis.createImageBitmap !== "function") {
    throw new Error("Image decoding is unavailable.");
  }
  const bitmap = await globalThis.createImageBitmap(blob);
  try {
    const size = thumbnailSize(bitmap.width, bitmap.height, maxEdge);
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(size.width, size.height);
      const context = canvas.getContext("2d");
      if (context === null) {
        throw new Error("Canvas is unavailable.");
      }
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      return await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
    }
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new Error("Canvas is unavailable.");
    }
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) =>
          value === null
            ? reject(new Error("Thumbnail encoding failed."))
            : resolve(value),
        "image/webp",
        0.8,
      );
    });
  } finally {
    bitmap.close();
  }
}

export function MediaThumbnail({
  mediaId,
  kind = "image",
  alt,
  className,
  maxEdge = 192,
}: MediaThumbnailProps) {
  const media = useMediaContext();
  const [url, setUrl] = useState<string | null>(
    () => media?.peekThumbnail(mediaId, maxEdge) ?? null,
  );
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const placeholderRef = useRef<HTMLSpanElement | null>(null);

  // A poster downloads the whole video, so wait until the row is near the
  // viewport instead of decoding the entire page at once.
  useEffect(() => {
    if (kind !== "video" || visible) {
      return;
    }
    const node = placeholderRef.current;
    if (node === null || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "150px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [kind, visible]);

  useEffect(() => {
    // A reused thumbnail slot must never show the previous media's object URL
    // or keep a stale failure flag for the new item.
    setFailed(false);
    setUrl(null);
    if ((kind !== "image" && kind !== "video") || media === null) {
      return;
    }
    if (kind === "video" && !visible) {
      return;
    }
    let cancelled = false;
    let acquired = false;
    const cached = media.acquireThumbnail(mediaId, maxEdge);
    if (cached !== null) {
      setUrl(cached);
      return () => {
        media.releaseThumbnail(mediaId, maxEdge);
      };
    }
    media
      .ensureBlob(mediaId)
      .then(async (blob) => {
        const thumbnail =
          kind === "video"
            ? await videoPoster(blob, maxEdge)
            : await makeThumbnail(blob, maxEdge);
        if (cancelled) {
          return;
        }
        media.putThumbnail(mediaId, maxEdge, thumbnail);
        const resolved = media.acquireThumbnail(mediaId, maxEdge);
        if (resolved === null) {
          setFailed(true);
          return;
        }
        acquired = true;
        setUrl(resolved);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
      if (acquired) {
        media.releaseThumbnail(mediaId, maxEdge);
      }
    };
  }, [kind, maxEdge, media, mediaId, visible]);

  if (kind === "audio") {
    return (
      <span className={styles.iconFallback}>
        <MediaKindIcon kind={kind} />
      </span>
    );
  }

  if (url !== null) {
    return (
      <img
        src={url}
        alt={alt ?? ""}
        loading="lazy"
        decoding="async"
        className={className}
        data-media-thumbnail={mediaId}
      />
    );
  }

  if (kind !== "image") {
    return (
      <span ref={placeholderRef} className={styles.iconFallback}>
        <MediaKindIcon kind={kind} />
      </span>
    );
  }

  if (failed) {
    return (
      <MediaImage
        mediaId={mediaId}
        alt={alt}
        className={className}
      />
    );
  }

  return <span className={styles.fallback} aria-hidden="true" />;
}
