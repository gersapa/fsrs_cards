import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";

import {
  getReviewTheaterPreferences,
  subscribeReviewTheaterPreferences,
} from "./reviewTheaterPreferences";
import { StudyPresentationSurface } from "./StudyPresentationSurface";
import { useStudyPresentation } from "./studyPresentation";
import type { PanelProps } from "./types";
import styles from "./lazyPanel.module.css";

export type PreloadablePanel = ComponentType<PanelProps> & {
  /** Fetch and resolve the panel module so its first mount is synchronous. */
  preload: () => Promise<void>;
};

/**
 * Shown while a lazy panel module loads. A presented (Focus/Theater) panel
 * keeps the same surface up during the load, so replacing one study panel
 * with another never flashes the shell between the two surfaces.
 */
function PanelLoadingSurface(props: PanelProps) {
  const [mode, setMode] = useStudyPresentation(props.instance.id, props.active);
  const [preferences, setPreferences] = useState(getReviewTheaterPreferences);
  const rootRef = useRef<HTMLElement | null>(null);
  useEffect(
    () =>
      subscribeReviewTheaterPreferences(() =>
        setPreferences(getReviewTheaterPreferences()),
      ),
    [],
  );
  if (mode === "normal") {
    return <div data-testid="panel-loading" />;
  }
  const title = props.instance.title;
  return (
    <StudyPresentationSurface
      mode={mode}
      preferences={preferences}
      rootRef={rootRef}
      className={styles.panel}
      testId="presented-panel-loading"
      ariaLabel={title}
      tabIndex={-1}
      theaterTitle={title}
      theaterAriaLabel={`${title} theater window`}
      theaterCloseLabel={`Close ${title} theater`}
      theaterResizeLabel={`Resize ${title} theater`}
      theaterTestId="presented-panel-theater-window"
      onExit={() => setMode("normal")}
    >
      <span className={styles.label}>Loading {title.toLowerCase()}…</span>
    </StudyPresentationSurface>
  );
}

/**
 * Wrap a panel's dynamic import so the registry keeps exposing a module-level
 * component function (its contract) while the panel code is only fetched when
 * the pane is first created.
 */
export function lazyPanel(
  load: () => Promise<{ default: ComponentType<PanelProps> }>,
): PreloadablePanel {
  let loaded: ComponentType<PanelProps> | null = null;
  let pending: Promise<{ default: ComponentType<PanelProps> }> | null = null;
  const loadOnce = () => {
    if (pending === null) {
      pending = load().then((module) => {
        loaded = module.default;
        return module;
      });
    }
    return pending;
  };
  const Lazy = lazy(loadOnce);
  const preload = () => loadOnce().then(() => undefined);

  function LazyPanel(props: PanelProps) {
    if (loaded !== null) {
      const Panel = loaded;
      return <Panel {...props} />;
    }
    return (
      <Suspense fallback={<PanelLoadingSurface {...props} />}>
        <Lazy {...props} />
      </Suspense>
    );
  }
  LazyPanel.preload = preload;
  return LazyPanel;
}
