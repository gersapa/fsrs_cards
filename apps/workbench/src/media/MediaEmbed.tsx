import {
  createContext,
  useContext,
  useEffect,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import styles from "./MediaEmbed.module.css";
import { useMediaAsset } from "./useMediaAsset";

/**
 * True while rendering inside a link. Media inside a link already opens the
 * link's own viewer, so it must not also become an inline zoom target.
 */
export const MediaEmbedLinkContext = createContext(false);

export interface MediaEmbedProps {
  mediaId: string;
  alt?: string;
  title?: string;
  className?: string;
  fallbackClassName?: string;
  loading?: "eager" | "lazy";
  /** Wrap the image with the Review zoom frame, cursor, and hover badge. */
  zoomable?: boolean;
  onLoad?: (image: HTMLImageElement) => void;
  onError?: () => void;
}

export interface MediaZoomFrameProps {
  children: ReactNode;
  /** Library image MIME; absent for a remote picture rendered from a link. */
  mimeType?: string | null;
  /** Known intrinsic aspect ratio; sizes a library SVG. */
  aspectRatio?: number | null;
}

/**
 * The Review inline-image zoom frame: zoom-in cursor, `data-zoomable` marker,
 * and a hover/focus badge. Shared by library embeds and remote link pictures so
 * both resolve through the same Review click delegation.
 */
export function MediaZoomFrame({
  children,
  mimeType = null,
  aspectRatio = null,
}: MediaZoomFrameProps) {
  const frameStyle =
    aspectRatio === null
      ? undefined
      : ({ "--media-aspect-ratio": String(aspectRatio) } as CSSProperties);

  return (
    <span
      className={styles.zoomable}
      data-zoomable="true"
      data-media-mime={mimeType ?? undefined}
      data-aspect-ready={aspectRatio === null ? undefined : "true"}
      style={frameStyle}
    >
      {children}
      <span
        className={styles.zoomBadge}
        data-testid="media-zoom-badge"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.5 15.5 5 5" />
        </svg>
      </span>
    </span>
  );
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
  zoomable = false,
  onLoad,
  onError,
}: MediaEmbedProps) {
  const { url, kind, mimeType, state } = useMediaAsset(mediaId);
  const insideLink = useContext(MediaEmbedLinkContext);
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);

  useEffect(() => {
    setAspectRatio(null);
  }, [url]);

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

  const image = (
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
      data-media-mime={mimeType ?? undefined}
      draggable={false}
      onLoad={(event) => {
        const loaded = event.currentTarget;
        if (loaded.naturalWidth > 0 && loaded.naturalHeight > 0) {
          setAspectRatio(loaded.naturalWidth / loaded.naturalHeight);
        }
        onLoad?.(loaded);
      }}
      onError={onError}
    />
  );

  if (!zoomable || insideLink) {
    return image;
  }

  return (
    <MediaZoomFrame mimeType={mimeType} aspectRatio={aspectRatio}>
      {image}
    </MediaZoomFrame>
  );
}
