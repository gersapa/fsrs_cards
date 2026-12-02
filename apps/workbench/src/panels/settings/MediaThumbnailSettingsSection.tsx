import { useEffect, useState } from "react";

import {
  getMediaLibraryPrefs,
  saveMediaLibraryPrefs,
  subscribeMediaLibraryPrefs,
  type MediaLibraryPrefs,
} from "../../media/mediaPreferences";
import {
  DEFAULT_THUMBNAIL_MAX,
  MAX_THUMBNAIL_MAX,
  MIN_THUMBNAIL_MAX,
  THUMBNAIL_SLIDER_STEP,
  clampThumbnailMax,
  clampThumbnailSize,
} from "../../media/mediaThumbnailSize";
import { NumberInput } from "../../shell/NumberInput";
import styles from "./SettingsPanel.module.css";

/** Profile-local cap for the Media Library thumbnail grid. */
export function MediaThumbnailSettingsSection() {
  const [prefs, setPrefs] = useState<MediaLibraryPrefs>(getMediaLibraryPrefs);

  useEffect(
    () => subscribeMediaLibraryPrefs(() => setPrefs(getMediaLibraryPrefs())),
    [],
  );

  function changeMax(value: number) {
    const thumbnailMax = clampThumbnailMax(value);
    setPrefs(
      saveMediaLibraryPrefs({
        ...prefs,
        thumbnailMax,
        thumbnailSize: clampThumbnailSize(prefs.thumbnailSize, thumbnailMax),
      }),
    );
  }

  return (
    <section
      className={styles.block}
      data-testid="media-thumbnail-settings"
    >
      <h2>Media Library thumbnails</h2>
      <p className={styles.blockHint}>
        The largest size the thumbnail grid can zoom to. In the Media Library,
        Ctrl/Cmd + +/- or Ctrl/Cmd + wheel adjusts the current size up to this
        cap; the Thumbnails toolbar also has a size slider.
      </p>
      <div className={styles.row}>
        <label>
          Maximum thumbnail size (px)
          <NumberInput
            data-testid="media-thumbnail-max"
            min={MIN_THUMBNAIL_MAX}
            max={MAX_THUMBNAIL_MAX}
            step={THUMBNAIL_SLIDER_STEP}
            value={prefs.thumbnailMax}
            fallback={DEFAULT_THUMBNAIL_MAX}
            onChange={(value) => changeMax(value)}
          />
        </label>
      </div>
      <p className={styles.hint}>
        Recommended maximum: 320 px, which shows about 3–4 tiles across a
        typical pane. The allowed range is {MIN_THUMBNAIL_MAX}–
        {MAX_THUMBNAIL_MAX} px. Lowering the maximum also shrinks the current
        size to fit. This preference stays in this browser profile.
      </p>
    </section>
  );
}
