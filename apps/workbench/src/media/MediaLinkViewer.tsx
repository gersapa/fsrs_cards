import { FloatingWindow } from "../shell/FloatingWindow";
import { MediaImage } from "./MediaImage";
import styles from "./MediaLinkViewer.module.css";

export interface MediaLinkViewerProps {
  mediaId: string;
  /** The link text, used as the window title and the image alt text. */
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
  const title = label.trim() || "Linked image";
  return (
    <FloatingWindow
      title={title}
      ariaLabel={`Linked image: ${title}`}
      closeLabel="Close linked image"
      resizeLabel="Resize linked image window"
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
        <MediaImage
          mediaId={mediaId}
          alt={title}
          className={styles.image}
          fallbackClassName={styles.missing}
        />
      </div>
    </FloatingWindow>
  );
}
