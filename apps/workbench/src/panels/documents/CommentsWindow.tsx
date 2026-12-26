import { MarkdownFieldEditor } from "../../noteEditor/MarkdownFieldEditor";
import { createPlatformAdapter } from "../../platform";
import { FloatingWindow } from "../../shell/FloatingWindow";
import { commentsWindowBoxPreference } from "./commentsWindowPreferences";
import styles from "./CommentsWindow.module.css";

export interface CommentsWindowProps {
  value: string;
  /** An element inside the owning window; keeps a detached pane's overlay. */
  container: Element | null;
  onChange(value: string): void;
  onClose(): void;
}

const ignoreFiles = () => false;

/**
 * A small non-modal Markdown window for writing document comments while the
 * rendered article stays visible and scrollable behind it. Edits flow through
 * the owning panel's auto-save queue; closing the window flushes them.
 */
export function CommentsWindow({
  value,
  container,
  onChange,
  onClose,
}: CommentsWindowProps) {
  return (
    <FloatingWindow
      title="Comments"
      ariaLabel="Document comments"
      closeLabel="Close comments"
      resizeLabel="Resize comments window"
      onClose={onClose}
      container={container}
      modal={false}
      preferredWidth={380}
      preferredHeight={340}
      minWidth={260}
      minHeight={200}
      maxWidthFraction={0.5}
      maxHeightFraction={0.75}
      testId="document-comments-window"
      rememberBox={commentsWindowBoxPreference}
    >
      <div className={styles.layout}>
        <div className={styles.editor}>
          <MarkdownFieldEditor
            fieldName="comments"
            value={value}
            previewLinks
            rtl={false}
            fontName={null}
            fontSize={null}
            placeholderText="Write comments…"
            focusRequest={null}
            onChange={(next) => onChange(next)}
            onFocus={() => {}}
            onPasteFiles={ignoreFiles}
            onDropFiles={ignoreFiles}
            onOpenMediaLink={() => {}}
            onOpenExternalLink={(url) => {
              void createPlatformAdapter().openExternal(url);
            }}
          />
        </div>
        <p className={styles.hint}>Comments save automatically.</p>
      </div>
    </FloatingWindow>
  );
}
