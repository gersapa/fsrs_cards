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
  mediaId: string;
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

/**
 * The floating target of `[text](media:<uuid>)`, or the zoom viewer opened by
 * double-clicking an inline library image in Review. It only reads the local
 * media store; the viewer never navigates the workbench or opens a remote page.
 */
export function MediaLinkViewer({
  mediaId,
  label,
  container,
  onClose,
  variant = "link",
  naturalSize = null,
  surfaceSize = null,
  reviewOwned = false,
}: MediaLinkViewerProps) {
  const imageMode = variant === "image";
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
  const { url, kind } = useMediaAsset(mediaId);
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
    </FloatingWindow>
  );
}
