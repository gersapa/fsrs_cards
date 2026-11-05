import type { ActivityId } from "./layout/schema";

export type ActivityClick =
  | { kind: "collapse" }
  | { kind: "select"; activity: ActivityId };

/**
 * Activity bar click semantics for the primary sidebar.
 *
 * The icons only choose or toggle the contextual sidebar. They never open,
 * focus, replace, or re-scope a middle pane.
 *
 * - clicking the active icon while the sidebar is open collapses it;
 * - clicking any other icon selects that activity and opens the sidebar;
 * - clicking the active icon while the sidebar is collapsed selects it again,
 *   which reopens the same sidebar.
 */
export function resolveActivityClick(
  active: ActivityId,
  sidebarOpen: boolean,
  clicked: ActivityId,
): ActivityClick {
  return sidebarOpen && active === clicked
    ? { kind: "collapse" }
    : { kind: "select", activity: clicked };
}
