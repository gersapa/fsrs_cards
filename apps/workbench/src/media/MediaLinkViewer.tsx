import { FloatingWindow } from "../shell/FloatingWindow";
import {
  IMAGE_VIEWER_MAX_FRACTION,
  IMAGE_VIEWER_MIN_HEIGHT,
  IMAGE_VIEWER_MIN_WIDTH,
  naturalImageViewerWindowSize,
  reviewSurfaceImageViewerSize,
} from "./imageViewer";
import { MediaEmbed } from "./MediaEmbed";
import { ZoomableImage } from "./ZoomableImage";
import { useMediaAsset } from "./useMediaAsset";
import styles from "./MediaLinkViewer.module.css";

export interface MediaLinkViewerProps {
  /** Local media id for a `media:` target or a library inline image. */
  mediaId?: string;
  /** Direct remote picture URL for an inline image rendered from a card link. */
  src?: string;
  /** The link text or image alt text, used as the window title. */
  label: string;
  /** An element inside the owning window; keeps a detached pane's overlay. */
  container?: Element | null;
  onClose: () => void;
  /** "image" opens at the natural size supplied below; "link" keeps the old box. */
  variant?: "link" | "image";
  /** The inline image's intrinsic CSS-pixel size (unmeasured fallback). */
  naturalSize?: { width: number; height: number } | null;
  /** The current Review surface; the viewer matches it exactly when present. */
  surfaceSize?: { width: number; height: number } | null;
  /** Let Review's O/T shortcuts work while this viewer covers the surface. */
  reviewOwned?: boolean;
}

/** The library branch owns the media-store hook, so the remote branch never runs it. */
function LibraryImageBody({
  mediaId,
  imageMode,
  title,
}: {
  mediaId: string;
  imageMode: boolean;
  title: string;
}) {
  const { url, kind } = useMediaAsset(mediaId);
  return (
    <div className={styles.body}>
      {url !== null && kind === "image" ? (
        <ZoomableImage
          src={url}
          mediaId={mediaId}
          alt={title}
          title={title}
          className={styles.viewer}
          suppressDoubleClickMs={imageMode ? 350 : undefined}
        />
      ) : (
        <MediaEmbed
          mediaId={mediaId}
          alt={title}
          className={styles.image}
          fallbackClassName={styles.missing}
        />
      )}
    </div>
  );
}

/** A remote picture rendered from a card link; it loads directly by URL. */
function RemoteImageBody({ src, title }: { src: string; title: string }) {
  return (
    <div className={styles.body}>
      <ZoomableImage
        src={src}
        alt={title}
        title={title}
        className={styles.viewer}
        suppressDoubleClickMs={350}
      />
    </div>
  );
}

/**
 * The floating target of `[text](media:<uuid>)`, the zoom viewer opened by
 * double-clicking an inline image in Review, or — for a card link that renders
 * as a picture — a direct remote URL. Library sources are read from the local
 * media store; remote sources are the already-sanitized `https:` picture the
 * card showed. The viewer never navigates the workbench.
 */
export function MediaLinkViewer({
  mediaId,
  src,
  label,
  container,
  onClose,
  variant = "link",
  naturalSize = null,
  surfaceSize = null,
  reviewOwned = false,
}: MediaLinkViewerProps) {
  const imageMode = variant === "image" || src !== undefined;
  const surfaceWindow = imageMode
    ? reviewSurfaceImageViewerSize(surfaceSize)
    : null;
  const imageWindow =
    surfaceWindow ??
    (imageMode
      ? naturalImageViewerWindowSize(
          naturalSize?.width ?? 0,
          naturalSize?.height ?? 0,
        )
      : null);
  const title = label.trim() || (imageMode ? "Image" : "Linked media");
  return (
    <FloatingWindow
      title={title}
      ariaLabel={imageMode ? `Image: ${title}` : `Linked media: ${title}`}
      closeLabel={imageMode ? "Close image viewer" : "Close linked media"}
      resizeLabel={
        imageMode ? "Resize image viewer" : "Resize linked media window"
      }
      onClose={onClose}
      container={container}
      // The zoomed image viewer is an explicit-close window: outside presses and
      // Escape are ignored (Escape is consumed so Review does not react), and
      // only the title-bar × button or Ctrl/Cmd+W closes it.
      closeOnEscape={!imageMode}
      swallowEscape={imageMode}
      preferredWidth={imageWindow?.width ?? 860}
      preferredHeight={imageWindow?.height ?? 640}
      minWidth={imageMode ? IMAGE_VIEWER_MIN_WIDTH : 320}
      minHeight={imageMode ? IMAGE_VIEWER_MIN_HEIGHT : 240}
      maxWidth={surfaceWindow?.width}
      maxHeight={surfaceWindow?.height}
      maxWidthFraction={
        imageMode && surfaceWindow === null
          ? IMAGE_VIEWER_MAX_FRACTION
          : undefined
      }
      maxHeightFraction={
        imageMode && surfaceWindow === null
          ? IMAGE_VIEWER_MAX_FRACTION
          : undefined
      }
      margin={surfaceWindow === null ? undefined : 0}
      reviewOwned={imageMode && reviewOwned}
      testId={imageMode ? "media-image-viewer" : "media-link-viewer"}
      rememberSizeKey={
        imageMode ? undefined : "fsrs-cards.media-link-viewer.size.v1"
      }
    >
      {src !== undefined ? (
        <RemoteImageBody src={src} title={title} />
      ) : mediaId !== undefined ? (
        <LibraryImageBody
          mediaId={mediaId}
          imageMode={imageMode}
          title={title}
        />
      ) : null}
    </FloatingWindow>
  );
}
