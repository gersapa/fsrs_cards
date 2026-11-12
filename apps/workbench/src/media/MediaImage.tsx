import { useCallback, useEffect, useRef } from "react";

import styles from "./MediaImage.module.css";
import { useMediaAsset } from "./useMediaAsset";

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
  const { url, state } = useMediaAsset(mediaId);
  const reportedSrcRef = useRef<string | null>(null);
  const missingReportedRef = useRef<string | null>(null);

  const reportLoad = useCallback(
    (image: HTMLImageElement) => {
      if (reportedSrcRef.current === image.src) {
        return;
      }
      reportedSrcRef.current = image.src;
      onLoad?.(image);
    },
    [onLoad],
  );

  const attachImageRef = useCallback(
    (image: HTMLImageElement | null) => {
      if (image && image.complete && image.naturalWidth > 0) {
        reportLoad(image);
      }
    },
    [reportLoad],
  );

  useEffect(() => {
    if (state !== "missing" || missingReportedRef.current === mediaId) {
      return;
    }
    missingReportedRef.current = mediaId;
    onError?.();
  }, [mediaId, onError, state]);

  if (url !== null) {
    return (
      <img
        ref={attachImageRef}
        src={url}
        alt={alt ?? ""}
        title={title}
        loading={loading}
        decoding="async"
        referrerPolicy="no-referrer"
        className={className}
        data-media-id={mediaId}
        draggable={false}
        onLoad={(event) => reportLoad(event.currentTarget)}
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
