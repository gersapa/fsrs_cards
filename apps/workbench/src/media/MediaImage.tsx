import { useEffect, useState } from "react";

import { useMediaContext } from "./MediaContext";
import styles from "./MediaImage.module.css";

export interface MediaImageProps {
  mediaId: string;
  alt?: string;
  title?: string;
  className?: string;
  fallbackClassName?: string;
  loading?: "eager" | "lazy";
  onLoad?: (image: HTMLImageElement) => void;
  onError?: () => void;
}

type MediaState = "loading" | "ready" | "missing";

export function MediaImage({
  mediaId,
  alt,
  title,
  className,
  fallbackClassName,
  loading = "lazy",
  onLoad,
  onError,
}: MediaImageProps) {
  const media = useMediaContext();
  const [url, setUrl] = useState<string | null>(
    () => media?.peek(mediaId) ?? null,
  );
  const [state, setState] = useState<MediaState>(
    url === null ? "loading" : "ready",
  );

  useEffect(() => {
    const initial = media?.peek(mediaId) ?? null;
    setUrl(initial);
    setState(initial === null ? "loading" : "ready");
    if (media === null) {
      setState("missing");
      return;
    }

    let cancelled = false;
    let acquired = false;
    media
      .resolveAndAcquire(mediaId)
      .then((resolved) => {
        if (cancelled) {
          media.release(mediaId);
          return;
        }
        acquired = true;
        setUrl(resolved);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setState("missing");
        }
      });

    return () => {
      cancelled = true;
      if (acquired) {
        media.release(mediaId);
      }
    };
  }, [media, mediaId]);

  if (url !== null) {
    return (
      <img
        src={url}
        alt={alt ?? ""}
        title={title}
        loading={loading}
        decoding="async"
        referrerPolicy="no-referrer"
        className={className}
        data-media-id={mediaId}
        draggable={false}
        onLoad={(event) => onLoad?.(event.currentTarget)}
        onError={onError}
      />
    );
  }

  return (
    <span
      className={fallbackClassName ?? styles.fallback}
      data-media-state={state}
    >
      [{alt || "image"}]
    </span>
  );
}
