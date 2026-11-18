import type { TagOut } from "@fsrs-cards/api-client";
import { useEffect, useMemo, useState } from "react";

import { ContextMenu } from "../ContextMenu";
import {
  getOverviewScope,
  subscribeOverviewScope,
  type OverviewScope,
} from "../overviewScope";
import { useServices } from "../PanelServicesContext";
import { tagSearch } from "../searchSyntax";
import { buildTagTree, type TagTreeNode } from "../tagTree";
import styles from "./Sidebar.module.css";

/** The Tags section's body; the stack header supplies its title. */
export function TagsSection() {
  const { client, events } = useServices();
  const [tags, setTags] = useState<TagOut[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [scope, setScope] = useState<OverviewScope>(() => getOverviewScope());
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    node: TagTreeNode;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      client
        .listTags()
        .then((next) => {
          if (!active) {
            return;
          }
          setTags(next);
          setStatus("ready");
        })
        .catch(() => {
          if (active) {
            setStatus("error");
          }
        });
    };
    load();
    const offs = [
      events.on("cards.changed", load),
      events.on("note.saved", load),
      events.on("note.deleted", load),
      events.on("library.changed", load),
    ];
    return () => {
      active = false;
      offs.forEach((off) => off());
    };
  }, [client, events]);

  useEffect(() => {
    return subscribeOverviewScope(() => setScope(getOverviewScope()));
  }, []);

  const tree = useMemo(() => buildTagTree(tags), [tags]);

  function toggle(path: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function openTag(node: TagTreeNode) {
    events.emit("overview.scopeRequested", {
      deckId: null,
      query: tagSearch(node.path),
      label: node.path,
    });
  }

  function renderNodes(nodes: TagTreeNode[], depth: number) {
    return (
      <ul className={styles.treeList}>
        {nodes.map((node) => {
          const isCollapsed = collapsed.has(node.path);
          const hasChildren = node.children.length > 0;
          const active =
            scope.deckId === null && scope.query === tagSearch(node.path);
          return (
            <li key={node.path}>
              <div
                className={styles.treeRow}
                style={{ paddingLeft: `${depth * 12}px` }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenu({
                    x: event.clientX,
                    y: event.clientY,
                    node,
                  });
                }}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    className={styles.treeToggle}
                    aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${node.path}`}
                    aria-expanded={!isCollapsed}
                    onClick={() => toggle(node.path)}
                  >
                    {isCollapsed ? "▸" : "▾"}
                  </button>
                ) : (
                  <span className={styles.treeSpacer} />
                )}
                <button
                  type="button"
                  className={`${styles.treeName} ${
                    active ? styles.treeNameActive : ""
                  }`}
                  title={`${node.path} — ${node.total} tag assignments${
                    hasChildren
                      ? " (a note can appear under several child tags)"
                      : ""
                  }`}
                  aria-current={active ? "true" : undefined}
                  data-tag-path={node.path}
                  onClick={() => openTag(node)}
                >
                  {node.segment} ({node.total})
                </button>
              </div>
              {hasChildren && !isCollapsed
                ? renderNodes(node.children, depth + 1)
                : null}
            </li>
          );
        })}
      </ul>
    );
  }

  if (status === "loading") {
    return <p className={styles.sectionHint}>Loading tags…</p>;
  }
  if (status === "error") {
    return <p className={styles.sectionHint}>Tags are unavailable.</p>;
  }
  if (tree.length === 0) {
    return <p className={styles.sectionHint}>No tags yet.</p>;
  }
  return (
    <div aria-label="Tags">
      {renderNodes(tree, 0)}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={`Actions for ${menu.node.path}`}
          items={[
            {
              label: "Open in Browser",
              onSelect: () =>
                events.emit("browse.searchRequested", {
                  query: tagSearch(menu.node.path),
                }),
            },
          ]}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}
