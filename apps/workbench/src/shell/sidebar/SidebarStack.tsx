import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import {
  loadSidebarOrder,
  moveSidebarSection,
  saveSidebarOrder,
  shiftSidebarSection,
} from "../sidebarOrder";
import {
  SECTION_DEFINITIONS,
  loadSidebarStackState,
  saveSidebarStackState,
  type SidebarSectionId,
  type SidebarStackState,
} from "../sidebarStack";
import {
  computeLayout,
  effectiveMaxFraction,
  minFractionFor,
  resizePair,
  splitterPairs,
  toggleSection,
  visibleSectionIds,
} from "../sidebarStackLayout";
import { SectionHeader } from "./SectionHeader";
import { SectionSplitter } from "./SectionSplitter";
import styles from "./Sidebar.module.css";

const NO_HIDDEN: readonly SidebarSectionId[] = [];

interface DragState {
  above: SidebarSectionId;
  below: SidebarSectionId;
  startY: number;
  bodyHeight: number;
  startState: SidebarStackState;
}

interface SectionDrop {
  id: SidebarSectionId;
  position: "before" | "after";
}

/** The pointer's half of a section's header decides before/after. */
function sectionDropPosition(
  section: HTMLElement,
  clientY: number,
): "before" | "after" {
  const header = section.querySelector<HTMLElement>("[data-section-header]");
  const rect = (header ?? section).getBoundingClientRect();
  return clientY < rect.top + rect.height / 2 ? "before" : "after";
}

export function SidebarStack({
  panes,
  menus,
  hidden = NO_HIDDEN,
}: {
  panes: Record<SidebarSectionId, ReactNode>;
  menus?: Partial<Record<SidebarSectionId, ReactNode>>;
  hidden?: readonly SidebarSectionId[];
}) {
  const [state, setState] = useState<SidebarStackState>(() =>
    loadSidebarStackState(),
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const [order, setOrder] = useState<readonly SidebarSectionId[]>(() =>
    loadSidebarOrder(),
  );
  const [draggingSection, setDraggingSection] =
    useState<SidebarSectionId | null>(null);
  const draggingSectionRef = useRef<SidebarSectionId | null>(null);
  const [sectionDrop, setSectionDrop] = useState<SectionDrop | null>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const visible = useMemo(
    () => visibleSectionIds(state, hidden, order),
    [state, hidden, order],
  );
  const layout = useMemo(
    () => computeLayout(state, hidden, order),
    [state, hidden, order],
  );
  const pairs = useMemo(
    () => splitterPairs(state, hidden, order),
    [state, hidden, order],
  );
  const layoutById = useMemo(
    () => new Map(layout.map((entry) => [entry.id, entry])),
    [layout],
  );
  const hasExpanded = layout.some((entry) => entry.expanded);

  // Organize mode hides Pinned; if it was the only open section, open Decks so
  // the stack never collapses to a wall of headers.
  useEffect(() => {
    if (visible.length === 0 || hasExpanded) {
      return;
    }
    const target = visible.includes("decks") ? "decks" : visible[0];
    if (!target) {
      return;
    }
    setState((current) => {
      const next = toggleSection(current, target, hidden, order);
      saveSidebarStackState(next);
      return next;
    });
  }, [hasExpanded, hidden, order, visible]);

  function commit(next: SidebarStackState) {
    setState(next);
    saveSidebarStackState(next);
  }

  function toggle(id: SidebarSectionId) {
    commit(toggleSection(state, id, hidden, order));
  }

  function applyOrder(next: readonly SidebarSectionId[]) {
    if (next.join("|") === order.join("|")) {
      return;
    }
    setOrder([...next]);
    saveSidebarOrder(next);
  }

  function beginSectionDrag(
    id: SidebarSectionId,
    event: ReactDragEvent<HTMLButtonElement>,
  ) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", id);
    draggingSectionRef.current = id;
    setDraggingSection(id);
  }

  function clearSectionDrag() {
    draggingSectionRef.current = null;
    setDraggingSection(null);
    setSectionDrop(null);
  }

  function dragOverSection(
    id: SidebarSectionId,
    event: ReactDragEvent<HTMLElement>,
  ) {
    // Deck rows also drag inside organize mode; only a section header's drag
    // may claim the section as a drop target.
    if (!draggingSectionRef.current || draggingSectionRef.current === id) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const position = sectionDropPosition(event.currentTarget, event.clientY);
    setSectionDrop((current) =>
      current?.id === id && current.position === position
        ? current
        : { id, position },
    );
  }

  function leaveSection(
    id: SidebarSectionId,
    event: ReactDragEvent<HTMLElement>,
  ) {
    if (!draggingSectionRef.current) {
      return;
    }
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) {
      return;
    }
    setSectionDrop((current) => (current?.id === id ? null : current));
  }

  function dropSection(id: SidebarSectionId, event: ReactDragEvent<HTMLElement>) {
    const dragged = draggingSectionRef.current;
    if (!dragged) {
      return;
    }
    event.preventDefault();
    const position =
      sectionDrop?.id === id
        ? sectionDrop.position
        : sectionDropPosition(event.currentTarget, event.clientY);
    clearSectionDrag();
    applyOrder(moveSidebarSection(order, dragged, id, position));
  }

  function moveSectionWithKeys(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    id: SidebarSectionId,
  ) {
    if (!event.altKey) {
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
      return;
    }
    event.preventDefault();
    applyOrder(
      shiftSidebarSection(order, id, event.key === "ArrowUp" ? -1 : 1),
    );
  }

  function measureBodyHeight(): number {
    const stack = stackRef.current;
    if (!stack) {
      return 0;
    }
    const rect = stack.getBoundingClientRect();
    const fixed = Array.from(
      stack.querySelectorAll<HTMLElement>("[data-section-header], [data-splitter]"),
    ).reduce((sum, element) => sum + element.getBoundingClientRect().height, 0);
    return Math.max(0, rect.height - fixed);
  }

  function beginDrag(
    event: ReactPointerEvent<HTMLDivElement>,
    above: SidebarSectionId,
    below: SidebarSectionId,
  ) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      above,
      below,
      startY: event.clientY,
      bodyHeight: measureBodyHeight(),
      startState: state,
    };
  }

  function moveDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.bodyHeight <= 0) {
      return;
    }
    const delta = (event.clientY - drag.startY) / drag.bodyHeight;
    setState(
      resizePair(drag.startState, drag.above, drag.below, delta, hidden, order),
    );
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) {
      return;
    }
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer may already be released.
    }
    saveSidebarStackState(stateRef.current);
  }

  function keySplitter(
    event: ReactKeyboardEvent<HTMLDivElement>,
    above: SidebarSectionId,
    below: SidebarSectionId,
  ) {
    let delta = 0;
    if (event.key === "ArrowUp") {
      delta = -0.02;
    } else if (event.key === "ArrowDown") {
      delta = 0.02;
    } else if (event.key === "Home") {
      delta = -1;
    } else if (event.key === "End") {
      delta = 1;
    } else {
      return;
    }
    event.preventDefault();
    commit(resizePair(state, above, below, delta, hidden, order));
  }

  return (
    <div className={styles.stack} ref={stackRef} data-testid="deck-sidebar-stack">
      {visible.map((id) => {
        const entry = layoutById.get(id);
        if (!entry) {
          return null;
        }
        const pair = pairs.find((candidate) => candidate.above === id);
        const title = SECTION_DEFINITIONS[id].title;
        const bodyId = `deck-section-body-${id}`;
        const titleId = `deck-section-title-${id}`;
        const aboveTitle = pair ? SECTION_DEFINITIONS[pair.above].title : "";
        const belowTitle = pair ? SECTION_DEFINITIONS[pair.below].title : "";
        const expanded = layout.filter((candidate) => candidate.expanded);
        const adjacentExpanded = expanded.map((candidate) => candidate.id);
        const dropPosition =
          sectionDrop?.id === id ? sectionDrop.position : null;
        const sectionClass = [
          styles.section,
          entry.expanded ? styles.expandedSection : styles.collapsedSection,
          draggingSection === id ? styles.sectionDragging : "",
          dropPosition === "before" ? styles.sectionDropBefore : "",
          dropPosition === "after" ? styles.sectionDropAfter : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <Fragment key={id}>
            <section
              className={sectionClass}
              style={
                entry.expanded
                  ? { flexGrow: entry.grow, flexBasis: 0, flexShrink: 1 }
                  : undefined
              }
              data-section={id}
              onDragOver={(event) => dragOverSection(id, event)}
              onDragLeave={(event) => leaveSection(id, event)}
              onDrop={(event) => dropSection(id, event)}
            >
              <SectionHeader
                sectionId={id}
                title={title}
                expanded={entry.expanded}
                bodyId={bodyId}
                menu={menus?.[id]}
                onToggle={() => toggle(id)}
                drag={{
                  onDragStart: (event) => beginSectionDrag(id, event),
                  onDragEnd: clearSectionDrag,
                  onKeyDown: (event) => moveSectionWithKeys(event, id),
                }}
              />
              {entry.expanded ? (
                <div
                  id={bodyId}
                  className={styles.body}
                  role="region"
                  aria-labelledby={titleId}
                >
                  {panes[id]}
                </div>
              ) : null}
            </section>
            {pair ? (
              <SectionSplitter
                label={`Resize ${aboveTitle} and ${belowTitle} sections`}
                value={Math.round((entry.grow ?? 0) * 100)}
                min={Math.round(
                  minFractionFor(pair.above, adjacentExpanded) * 100,
                )}
                max={Math.round(
                  effectiveMaxFraction(pair.above, adjacentExpanded) * 100,
                )}
                onPointerDown={(event) =>
                  beginDrag(event, pair.above, pair.below)
                }
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={(event) =>
                  keySplitter(event, pair.above, pair.below)
                }
              />
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
