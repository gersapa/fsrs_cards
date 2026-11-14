import { FloatingWindow } from "../shell/FloatingWindow";
import { MediaEmbed } from "./MediaEmbed";
import { ZoomableImage } from "./ZoomableImage";
import { useMediaAsset } from "./useMediaAsset";
import styles from "./MediaLinkViewer.module.css";

export interface MediaLinkViewerProps {
  mediaId: string;
  /** The link text, used as the window title and the missing-media label. */
  label: string;
  /** An element inside the owning window; keeps a detached pane's overlay. */
  container?: Element | null;
  onClose: () => void;
}

/**
 * The floating target of `[text](media:<uuid>)`. It only reads the local media
 * store; the link never navigates the workbench or opens a remote page.
 */
export function MediaLinkViewer({
  mediaId,
  label,
  container,
  onClose,
}: MediaLinkViewerProps) {
  const title = label.trim() || "Linked media";
  const { url, kind } = useMediaAsset(mediaId);
  return (
    <FloatingWindow
      title={title}
      ariaLabel={`Linked media: ${title}`}
      closeLabel="Close linked media"
      resizeLabel="Resize linked media window"
      onClose={onClose}
      container={container}
      preferredWidth={860}
      preferredHeight={640}
      minWidth={320}
      minHeight={240}
      testId="media-link-viewer"
      rememberSizeKey="fsrs-cards.media-link-viewer.size.v1"
    >
      <div className={styles.body}>
        {url !== null && kind === "image" ? (
          <ZoomableImage
            src={url}
            mediaId={mediaId}
            alt={title}
            title={title}
            className={styles.viewer}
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
