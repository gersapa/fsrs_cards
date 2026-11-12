import type { MediaListItemOut } from "@fsrs-cards/api-client";
import { createPortal } from "react-dom";

import { MediaImage } from "../../media/MediaImage";
import { MediaKindIcon } from "../../media/MediaKindIcon";
import { MediaThumbnail } from "../../media/MediaThumbnail";
import {
  MEDIA_PREVIEW_META_HEIGHT,
  placePreview,
  mediaPreviewSize,
} from "../../shell/previewPosition";
import {
  ownerWindowOf,
  portalTargetOf,
} from "../../shell/portalTarget";
import {
  formatMediaBytes,
  formatMediaDimensions,
  formatMediaDuration,
  mediaKindLabel,
  mediaUsageLabel,
} from "./mediaManagerModel";
import styles from "./MediaPanel.module.css";

export function MediaHoverPreview({
  item,
  x,
  y,
  container,
}: {
  item: MediaListItemOut;
  x: number;
  y: number;
  container: Element | null;
}) {
  const view = ownerWindowOf(container);
  const viewport = { width: view.innerWidth, height: view.innerHeight };
  const frame = mediaPreviewSize(item.width ?? 0, item.height ?? 0, viewport);
  const placement = placePreview(
    { x, y },
    {
      width: frame.width,
      height: frame.height + MEDIA_PREVIEW_META_HEIGHT,
    },
    viewport,
  );
  return createPortal(
    <div
      className={styles.hoverPreview}
      style={{
        left: placement.left,
        top: placement.top,
        width: frame.width,
      }}
      role="tooltip"
      data-testid="media-hover-preview"
      data-placement={placement.placement}
    >
      <div
        className={styles.hoverFrame}
        style={{ height: frame.height }}
      >
        {item.kind === "image" ? (
          <MediaImage
            mediaId={item.media_id}
            alt={item.original_name}
            className={styles.hoverImage}
          />
        ) : item.kind === "video" ? (
          <MediaThumbnail
            mediaId={item.media_id}
            kind="video"
            alt={item.original_name}
            className={styles.hoverImage}
            maxEdge={Math.max(frame.width, frame.height)}
          />
        ) : (
          <MediaKindIcon kind={item.kind} size={48} />
        )}
      </div>
      <div className={styles.hoverMeta}>
        <span className={styles.hoverName} title={item.original_name}>
          {item.original_name}
        </span>
        <span className={styles.hoverDetail}>
          {mediaKindLabel(item.kind)}
          {item.kind === "image"
            ? ` · ${formatMediaDimensions(item.width, item.height)}`
            : item.duration_ms !== null
              ? ` · ${formatMediaDuration(item.duration_ms)}`
              : ""}
          {` · ${formatMediaBytes(item.byte_size)} · ${mediaUsageLabel(item.usage_count)}`}
        </span>
      </div>
    </div>,
    portalTargetOf(container),
  );
}
