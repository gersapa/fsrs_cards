import { Fragment } from "react";

import { displayDeckPathSegments } from "./deckPath";
import styles from "./DeckPathBreadcrumb.module.css";

/**
 * Render a `Parent::Child::Leaf` deck path for display.
 *
 * Ancestors are muted and the current deck is bold. The separators are
 * decorative, so screen readers announce the segments without punctuation.
 * The uncollapsed path stays in the title for hover and truncated cells.
 */
export function DeckPathBreadcrumb({ path }: { path: string }) {
  const segments = displayDeckPathSegments(path);
  const title = path.split("::").filter((part) => part.length > 0).join(" › ");
  return (
    <span className={styles.breadcrumb} title={title}>
      {segments.map((segment, index) => (
        <Fragment key={`${index}-${segment}`}>
          {index > 0 ? (
            <span className={styles.separator} aria-hidden="true">
              ›
            </span>
          ) : null}
          <span
            className={
              index === segments.length - 1 ? styles.leaf : styles.ancestor
            }
          >
            {segment}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
