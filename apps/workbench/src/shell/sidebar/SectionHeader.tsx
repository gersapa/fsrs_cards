import type {
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from "react";

import type { SidebarSectionId } from "../sidebarStack";
import styles from "./Sidebar.module.css";

export interface SectionHeaderDrag {
  onDragStart: (event: ReactDragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
}

export function SectionHeader({
  sectionId,
  title,
  expanded,
  onToggle,
  bodyId,
  menu,
  drag,
}: {
  sectionId: SidebarSectionId;
  title: string;
  expanded: boolean;
  onToggle: () => void;
  bodyId: string;
  menu?: ReactNode;
  drag?: SectionHeaderDrag;
}) {
  return (
    <div className={styles.header} data-section-header>
      <button
        type="button"
        id={`deck-section-title-${sectionId}`}
        className={styles.headerToggle}
        aria-expanded={expanded}
        aria-controls={expanded ? bodyId : undefined}
        data-testid={`deck-section-${sectionId}`}
        draggable={drag !== undefined}
        title={
          drag
            ? "Drag to reorder this section; Alt+↑/↓ moves it"
            : undefined
        }
        aria-keyshortcuts={drag ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
        onDragStart={drag?.onDragStart}
        onDragEnd={drag?.onDragEnd}
        onKeyDown={drag?.onKeyDown}
        onClick={onToggle}
      >
        <span
          className={`${styles.chevron} ${expanded ? styles.chevronOpen : ""}`}
          aria-hidden="true"
        >
          ›
        </span>
        <span className={styles.title}>{title}</span>
        {drag ? (
          <span className={styles.dragGrip} aria-hidden="true">
            ⠿
          </span>
        ) : null}
      </button>
      {menu ?? (
        <button
          type="button"
          className={styles.sectionMenu}
          disabled
          aria-label={`${title} section options (coming soon)`}
          title="Section options (coming soon)"
          data-testid={`deck-section-menu-${sectionId}`}
        >
          ⋯
        </button>
      )}
    </div>
  );
}
