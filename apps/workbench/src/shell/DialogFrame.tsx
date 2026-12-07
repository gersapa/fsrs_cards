import { useEffect, useRef, type ReactNode } from "react";

import { HelpButton } from "./HelpButton";
import type { HelpTopic } from "./help";
import { ownerDocumentOf } from "./portalTarget";
import styles from "./DialogFrame.module.css";

/**
 * The shared window shell for pickers and small forms.
 *
 * It owns the scrim, the header (help + close), and Escape for the owning
 * document, so dialogs opened in a detached pane close in that pane.
 */
export function DialogFrame({
  title,
  subject,
  hint,
  helpTopic,
  testId,
  className,
  coverViewport = false,
  onClose,
  children,
}: {
  title: string;
  subject: string;
  hint: string;
  helpTopic: HelpTopic;
  testId: string;
  className?: string;
  /** Fixed positioning above panels, for surfaces outside a docked panel. */
  coverViewport?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const windowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const doc = ownerDocumentOf(windowRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    doc.addEventListener("keydown", onKeyDown);
    return () => doc.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className={`${styles.backdrop}${coverViewport ? ` ${styles.backdropViewport}` : ""}`}
      data-testid={testId}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={windowRef}
        className={`${styles.window} ${className ?? ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className={styles.header}>
          <h2>{title}</h2>
          <div className={styles.headerActions}>
            <HelpButton topic={helpTopic} hint={hint} subject={subject} />
            <button
              className={styles.close}
              type="button"
              aria-label={`Close ${subject}`}
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
