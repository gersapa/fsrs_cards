import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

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
  const stackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const visible = useMemo(
    () => visibleSectionIds(state, hidden),
    [state, hidden],
  );
  const layout = useMemo(() => computeLayout(state, hidden), [state, hidden]);
  const pairs = useMemo(() => splitterPairs(state, hidden), [state, hidden]);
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
      const next = toggleSection(current, target, hidden);
      saveSidebarStackState(next);
      return next;
    });
  }, [hasExpanded, hidden, visible]);

  function commit(next: SidebarStackState) {
    setState(next);
    saveSidebarStackState(next);
  }

  function toggle(id: SidebarSectionId) {
    commit(toggleSection(state, id, hidden));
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
    setState(resizePair(drag.startState, drag.above, drag.below, delta));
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
    commit(resizePair(state, above, below, delta));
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
        return (
          <Fragment key={id}>
            <section
              className={`${styles.section} ${
                entry.expanded ? styles.expandedSection : styles.collapsedSection
              }`}
              style={
                entry.expanded
                  ? { flexGrow: entry.grow, flexBasis: 0, flexShrink: 1 }
                  : undefined
              }
              data-section={id}
            >
              <SectionHeader
                sectionId={id}
                title={title}
                expanded={entry.expanded}
                bodyId={bodyId}
                menu={menus?.[id]}
                onToggle={() => toggle(id)}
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
