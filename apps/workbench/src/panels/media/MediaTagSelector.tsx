import type { MediaTagCountOut } from "@fsrs-cards/api-client";
import { useState, type DragEvent, type MouseEvent } from "react";

import {
  hasMediaTagDrag,
  readMediaTagDrag,
} from "./mediaTagDrag";
import { tagMatches } from "./mediaTags";
import styles from "./MediaPanel.module.css";

export interface MediaTagSelectorProps {
  tags: readonly MediaTagCountOut[];
  allTags: readonly MediaTagCountOut[] | null;
  showAll: boolean;
  filter: string;
  selected: readonly string[];
  width?: number;
  onFilter(value: string): void;
  onShowAll(value: boolean): void;
  onToggleTag(tag: string, event: MouseEvent): void;
  onManage(): void;
  onContextMenu(tag: string, event: MouseEvent): void;
  onDropTag(tag: string, mediaIds: readonly string[], remove: boolean): void;
}

export function MediaTagSelector({
  tags,
  allTags,
  showAll,
  filter,
  selected,
  width,
  onFilter,
  onShowAll,
  onToggleTag,
  onManage,
  onContextMenu,
  onDropTag,
}: MediaTagSelectorProps) {
  const [overTag, setOverTag] = useState<string | null>(null);
  const source = showAll && allTags !== null ? allTags : tags;
  const visible = source.filter((item) => tagMatches(item.tag, filter));

  function drop(event: DragEvent, tag: string) {
    event.preventDefault();
    setOverTag(null);
    if (!hasMediaTagDrag(event.dataTransfer)) {
      return;
    }
    const mediaIds = readMediaTagDrag(event.dataTransfer);
    if (mediaIds === null || mediaIds.length === 0) {
      return;
    }
    onDropTag(tag, mediaIds, event.shiftKey);
  }

  return (
    <aside
      className={styles.tagPane}
      aria-label="Media tags"
      style={width === undefined ? undefined : { width }}
    >
      <header className={styles.tagPaneHeader}>
        <h3>Tags</h3>
        <button
          type="button"
          className={styles.linkButton}
          onClick={onManage}
        >
          Manage…
        </button>
      </header>
      <div className={styles.tagPaneScope} role="group" aria-label="Tag scope">
        <button
          type="button"
          className={styles.tagScopeButton}
          aria-pressed={!showAll}
          onClick={() => onShowAll(false)}
        >
          Current results
        </button>
        <button
          type="button"
          className={styles.tagScopeButton}
          aria-pressed={showAll}
          onClick={() => onShowAll(true)}
        >
          All tags
        </button>
      </div>
      <input
        className={styles.tagFilter}
        type="search"
        aria-label="Filter tags"
        placeholder="Filter tags"
        value={filter}
        onChange={(event) => onFilter(event.target.value)}
      />
      {visible.length === 0 ? (
        <p className={styles.tagEmpty}>
          {showAll ? "No tags yet." : "No tags in these results."}
        </p>
      ) : (
        <div className={styles.tagList} role="listbox" aria-multiselectable="true">
          {visible.map((item) => {
            const active = selected.includes(item.tag);
            return (
              <button
                key={item.tag}
                type="button"
                role="option"
                data-testid={`media-tag-${item.tag}`}
                aria-selected={active}
                className={`${styles.tagRow}${
                  active ? ` ${styles.tagRowSelected}` : ""
                }${overTag === item.tag ? ` ${styles.tagRowOver}` : ""}`}
                title="Click to filter; drag selected media here; Shift-drop removes this tag"
                onClick={(event) => onToggleTag(item.tag, event)}
                onContextMenu={(event) => onContextMenu(item.tag, event)}
                onDragOver={(event) => {
                  if (!hasMediaTagDrag(event.dataTransfer)) {
                    return;
                  }
                  event.preventDefault();
                  event.dataTransfer.dropEffect = event.shiftKey
                    ? "move"
                    : "copy";
                  setOverTag(item.tag);
                }}
                onDragLeave={() => setOverTag(null)}
                onDrop={(event) => drop(event, item.tag)}
              >
                <span className={styles.tagRowName}>{item.tag}</span>
                <span className={styles.tagRowCount}>{item.count}</span>
              </button>
            );
          })}
        </div>
      )}
      {selected.length > 0 ? (
        <p className={styles.tagPaneHint}>
          {selected.length} tag{selected.length === 1 ? "" : "s"} selected ·
          matches all
        </p>
      ) : null}
    </aside>
  );
}
