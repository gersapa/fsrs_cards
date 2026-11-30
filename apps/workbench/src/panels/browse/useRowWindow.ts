import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";

import { ownerWindowOf } from "../../shell/portalTarget";
import {
  computeRowWindow,
  DEFAULT_OVERSCAN,
  DEFAULT_ROW_HEIGHT,
  scrollTopForRow,
  type RevealAlign,
  type RowWindow,
} from "./rowWindow";

export interface UseRowWindowInput {
  wrapRef: RefObject<HTMLDivElement | null>;
  count: number;
  rowHeight: number;
  headerHeight: number;
  overscan?: number;
  /** Hold the window while a native drag is in flight. */
  frozen?: boolean;
}

export interface RowWindowState extends RowWindow {
  scrollTop: number;
  viewportHeight: number;
  /** Scroll so `index` is revealed; the window updates in the same tick. */
  scrollToRow(index: number, align?: RevealAlign): void;
  /** Read the wrap's current scroll position into the window immediately. */
  syncScrollTop(): void;
}

interface Metrics {
  scrollTop: number;
  viewportHeight: number;
}

const ZERO_METRICS: Metrics = { scrollTop: 0, viewportHeight: 0 };

/**
 * Owns the scroll and resize plumbing behind the Browse row window. The
 * arithmetic lives in `rowWindow.ts`; this hook only measures the scroll
 * container and keeps the window state in sync with it.
 */
export function useRowWindow({
  wrapRef,
  count,
  rowHeight,
  headerHeight,
  overscan = DEFAULT_OVERSCAN,
  frozen = false,
}: UseRowWindowInput): RowWindowState {
  const [metrics, setMetrics] = useState<Metrics>(ZERO_METRICS);
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  const frameRef = useRef<number | null>(null);

  const commitMetrics = useCallback((next: Metrics) => {
    setMetrics((current) =>
      current.scrollTop === next.scrollTop &&
      current.viewportHeight === next.viewportHeight
        ? current
        : next,
    );
  }, []);

  const syncScrollTop = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) {
      return;
    }
    const next = {
      scrollTop: wrap.scrollTop,
      viewportHeight: wrap.clientHeight,
    };
    metricsRef.current = next;
    commitMetrics(next);
  }, [commitMetrics, wrapRef]);

  // rAF-throttled passive scroll listener on the scroll container.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) {
      return;
    }
    const win = ownerWindowOf(wrap);
    const onScroll = () => {
      if (frozenRef.current || frameRef.current !== null) {
        return;
      }
      frameRef.current = win.requestAnimationFrame(() => {
        frameRef.current = null;
        syncScrollTop();
      });
    };
    wrap.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      wrap.removeEventListener("scroll", onScroll);
      if (frameRef.current !== null) {
        win.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [syncScrollTop, wrapRef]);

  // First measurement and every viewport resize.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) {
      return;
    }
    syncScrollTop();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => syncScrollTop());
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [syncScrollTop, wrapRef]);

  // A shorter result or a taller viewport can leave the offset past the end.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) {
      return;
    }
    const available = Math.max(0, metrics.viewportHeight - headerHeight);
    const maxScroll = Math.max(
      0,
      count * (rowHeight > 0 ? rowHeight : DEFAULT_ROW_HEIGHT) - available,
    );
    if (wrap.scrollTop > maxScroll) {
      wrap.scrollTop = maxScroll;
      syncScrollTop();
    }
  }, [count, headerHeight, metrics.viewportHeight, rowHeight, syncScrollTop, wrapRef]);

  const window = useMemo(
    () =>
      computeRowWindow({
        scrollTop: metrics.scrollTop,
        viewportHeight: metrics.viewportHeight,
        headerHeight,
        rowHeight,
        count,
        overscan,
      }),
    [count, headerHeight, metrics, overscan, rowHeight],
  );

  const scrollToRow = useCallback(
    (index: number, align: RevealAlign = "nearest") => {
      const wrap = wrapRef.current;
      const current = metricsRef.current;
      const next = scrollTopForRow({
        index,
        count,
        rowHeight,
        viewportHeight:
          current.viewportHeight > 0
            ? current.viewportHeight
            : (wrap?.clientHeight ?? 0),
        headerHeight,
        currentScrollTop: wrap?.scrollTop ?? current.scrollTop,
        align,
      });
      if (wrap && Math.abs(wrap.scrollTop - next) > 0.5) {
        wrap.scrollTop = next;
      }
      const committed = {
        scrollTop: next,
        viewportHeight:
          wrap?.clientHeight ??
          (current.viewportHeight > 0 ? current.viewportHeight : 0),
      };
      metricsRef.current = committed;
      commitMetrics(committed);
    },
    [commitMetrics, count, headerHeight, rowHeight, wrapRef],
  );

  return {
    ...window,
    scrollTop: metrics.scrollTop,
    viewportHeight: metrics.viewportHeight,
    scrollToRow,
    syncScrollTop,
  };
}
