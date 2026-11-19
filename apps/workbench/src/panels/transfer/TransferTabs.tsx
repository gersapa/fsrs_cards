import { useRef, type KeyboardEvent } from "react";

import styles from "./TransferPanel.module.css";

export type TransferTab = "import" | "export";

export const TRANSFER_TABS: ReadonlyArray<{
  id: TransferTab;
  label: string;
}> = [
  { id: "import", label: "Import" },
  { id: "export", label: "Export" },
];

export function transferTabId(tab: TransferTab): string {
  return `transfer-tab-${tab}`;
}

export function transferPanelId(tab: TransferTab): string {
  return `transfer-panel-${tab}`;
}

/** Wrap Arrow/Home/End navigation across a horizontal tab list. */
export function nextTabIndex(
  current: number,
  key: string,
  count: number,
): number {
  if (count <= 0) {
    return 0;
  }
  switch (key) {
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return current;
  }
}

interface TransferTabsProps {
  active: TransferTab;
  onChange: (tab: TransferTab) => void;
}

export function TransferTabs({ active, onChange }: TransferTabsProps) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = nextTabIndex(index, event.key, TRANSFER_TABS.length);
    if (next === index) {
      return;
    }
    event.preventDefault();
    onChange(TRANSFER_TABS[next]?.id ?? "import");
    buttons.current[next]?.focus();
  }

  return (
    <div
      className={styles.tabList}
      role="tablist"
      aria-label="Import or export"
    >
      {TRANSFER_TABS.map((tab, index) => (
        <button
          key={tab.id}
          ref={(element) => {
            buttons.current[index] = element;
          }}
          type="button"
          role="tab"
          id={transferTabId(tab.id)}
          aria-selected={active === tab.id}
          aria-controls={transferPanelId(tab.id)}
          tabIndex={active === tab.id ? 0 : -1}
          data-testid={`transfer-tab-${tab.id}`}
          className={active === tab.id ? styles.tabActive : styles.tab}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => move(event, index)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
