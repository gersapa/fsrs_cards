import { useRef, useState } from "react";

import { ContextMenu, type ContextMenuItem } from "../ContextMenu";
import styles from "./Sidebar.module.css";

/** The section header's ⋯ button and its portal menu. */
export function SectionMenuButton({
  title,
  label,
  items,
  testId,
  active = false,
}: {
  title: string;
  label: string;
  items: ContextMenuItem[];
  testId: string;
  active?: boolean;
}) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={styles.sectionMenu}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={point !== null}
        data-active={active ? "true" : undefined}
        title={title}
        data-testid={testId}
        onClick={() => {
          const rect = buttonRef.current?.getBoundingClientRect();
          if (!rect) {
            return;
          }
          setPoint({ x: rect.right - 180, y: rect.bottom + 4 });
        }}
      >
        ⋯
      </button>
      {point ? (
        <ContextMenu
          x={point.x}
          y={point.y}
          label={label}
          items={items}
          onClose={() => setPoint(null)}
        />
      ) : null}
    </>
  );
}
