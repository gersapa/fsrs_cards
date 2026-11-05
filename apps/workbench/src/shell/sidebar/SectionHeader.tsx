import type { ReactNode } from "react";

import type { SidebarSectionId } from "../sidebarStack";
import styles from "./Sidebar.module.css";

export function SectionHeader({
  sectionId,
  title,
  expanded,
  onToggle,
  bodyId,
  menu,
}: {
  sectionId: SidebarSectionId;
  title: string;
  expanded: boolean;
  onToggle: () => void;
  bodyId: string;
  menu?: ReactNode;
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
        onClick={onToggle}
      >
        <span
          className={`${styles.chevron} ${expanded ? styles.chevronOpen : ""}`}
          aria-hidden="true"
        >
          ›
        </span>
        <span className={styles.title}>{title}</span>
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
