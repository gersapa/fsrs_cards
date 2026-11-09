import type { DeckColumns } from "../layout/schema";
import styles from "../DeckTree.module.css";

/**
 * The shared New/Learn/Due header for the Decks and Pinned tables. Both panes
 * must keep the same label order and grid tracks so the counts line up with
 * their rows; the Pinned table adds the trailing pin column.
 */
export function DeckColumnHeader({
  gridTemplate,
  columns,
  trailingPinColumn = false,
  sticky = false,
  testId,
}: {
  gridTemplate: string;
  columns: DeckColumns;
  trailingPinColumn?: boolean;
  sticky?: boolean;
  testId?: string;
}) {
  const className = [styles.tableHeader, sticky ? styles.stickyHeader : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={className}
      style={{
        gridTemplateColumns: trailingPinColumn
          ? `${gridTemplate} 20px`
          : gridTemplate,
      }}
      role="row"
      data-testid={testId}
    >
      <span aria-hidden="true" />
      {columns.new ? <span className={styles.headerCount}>New</span> : null}
      {columns.learn ? <span className={styles.headerCount}>Learn</span> : null}
      {columns.due ? <span className={styles.headerCount}>Due</span> : null}
      {trailingPinColumn ? <span aria-hidden="true" /> : null}
    </div>
  );
}
