import type { KeyboardEvent, MouseEvent } from "react";

import styles from "./MediaEmbed.module.css";
import { useMediaAsset } from "./useMediaAsset";

export interface MediaEmbedProps {
  mediaId: string;
  alt?: string;
  title?: string;
  className?: string;
  fallbackClassName?: string;
  loading?: "eager" | "lazy";
  onLoad?: (image: HTMLImageElement) => void;
  onError?: () => void;
}

/**
 * One `media:<uuid>` embed. The server's canonical MIME chooses the element:
 * an image, a video player, or an audio player. Controls are shown and
 * nothing autoplays.
 */
export function MediaEmbed({
  mediaId,
  alt,
  title,
  className,
  fallbackClassName,
  loading = "lazy",
  onLoad,
  onError,
}: MediaEmbedProps) {
  const { url, kind, state } = useMediaAsset(mediaId);

  if (url === null) {
    const label = alt || (kind === "video" ? "video" : kind === "audio" ? "audio" : "media");
    return (
      <span
        className={fallbackClassName ?? styles.fallback}
        data-media-state={state}
      >
        [{label}]
      </span>
    );
  }

  const stopClick = (event: MouseEvent<HTMLElement>) => {
    event.stopPropagation();
  };
  const stopKeys = (event: KeyboardEvent<HTMLElement>) => {
    // Escape must still reach the floating viewer and other overlays.
    if (event.key !== "Escape") {
      event.stopPropagation();
    }
  };

  if (kind === "video") {
    return (
      <video
        src={url}
        className={[styles.player, className].filter(Boolean).join(" ")}
        controls
        playsInline
        preload="metadata"
        data-media-id={mediaId}
        data-media-kind="video"
        onClick={stopClick}
        onAuxClick={stopClick}
        onKeyDown={stopKeys}
        onError={onError}
      >
        {alt || "Your browser cannot play this video."}
      </video>
    );
  }

  if (kind === "audio") {
    return (
      <audio
        src={url}
        className={[styles.audio, className].filter(Boolean).join(" ")}
        controls
        preload="metadata"
        data-media-id={mediaId}
        data-media-kind="audio"
        onClick={stopClick}
        onAuxClick={stopClick}
        onKeyDown={stopKeys}
        onError={onError}
      >
        {alt || "Your browser cannot play this audio."}
      </audio>
    );
  }

  return (
    <img
      src={url}
      alt={alt ?? ""}
      title={title}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      className={[styles.image, className].filter(Boolean).join(" ")}
      data-media-id={mediaId}
      data-media-kind="image"
      draggable={false}
      onLoad={(event) => onLoad?.(event.currentTarget)}
      onError={onError}
    />
  );
}
