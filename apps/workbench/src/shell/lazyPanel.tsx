import { Suspense, lazy, type ComponentType } from "react";

import type { PanelProps } from "./types";

/**
 * Wrap a panel's dynamic import so the registry keeps exposing a module-level
 * component function (its contract) while the panel code is only fetched when
 * the pane is first created.
 */
export function lazyPanel(
  load: () => Promise<{ default: ComponentType<PanelProps> }>,
): ComponentType<PanelProps> {
  const Lazy = lazy(load);
  return function LazyPanel(props: PanelProps) {
    return (
      <Suspense fallback={<div data-testid="panel-loading" />}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}
