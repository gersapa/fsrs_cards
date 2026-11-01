import type { ActivityId } from "./layout/schema";

export type ActivityClick =
  | { kind: "close" }
  | { kind: "select"; activity: ActivityId };

/**
 * Activity bar click semantics for the primary sidebar:
 *
 * - clicking the active icon while the sidebar is open closes it;
 * - clicking any other icon (or the active icon while the sidebar is closed)
 *   selects that activity and opens the sidebar.
 */
export function resolveActivityClick(
  active: ActivityId,
  sidebarOpen: boolean,
  clicked: ActivityId,
): ActivityClick {
  return sidebarOpen && active === clicked
    ? { kind: "close" }
    : { kind: "select", activity: clicked };
}
